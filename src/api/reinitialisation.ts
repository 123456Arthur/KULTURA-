// Mot de passe oublié : demande d'un lien par e-mail, vérification du lien, nouveau mot de passe.
// Une demande ne révèle jamais si l'adresse correspond à un compte. Un lien expire, ne sert qu'une fois,
// et chaque action est tracée dans audit_logs, sans jamais y écrire de mot de passe ni de jeton.
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import { auditer } from '../lib/audit';
import { courrielConfigure, envoyerCourriel, variablesSmtpManquantes } from '../lib/courriel';
import {
  DUREE_LIEN_MINUTES, empreinteJeton, genererJeton, lienReinitialisation, messageReinitialisation, messageTest,
} from '../lib/reinitialisation';
import { verifierPolitiqueMotDePasse } from '../lib/securite';
import { blocageConnexion, enregistrerEchecConnexion, hacherMotDePasse } from './auth';

// Tentatives acceptées pendant la fenêtre de blocage de 15 minutes (voir auth.ts).
const SEUIL_DEMANDES_ADRESSE = 3;
const SEUIL_DEMANDES_APPAREIL = 20;
const SEUIL_VERIFICATIONS = 40;
const SEUIL_REMISES = 20;
const SEUIL_TESTS = 5;

const MESSAGE_DEMANDE =
  'Si un compte existe pour cette adresse, un lien de réinitialisation vient d’être envoyé. Pense à vérifier tes courriers indésirables.';
/** Message commun à un lien expiré, déjà utilisé, remplacé ou inconnu : on ne précise pas lequel. */
const MESSAGE_LIEN_INVALIDE =
  'Ce lien n’est plus valide : il a expiré, a déjà servi, ou a été remplacé par un lien plus récent. Demande un nouveau lien.';
const REQUIS_PROPRIETAIRE = 'Réservé au propriétaire du site.';
const NON_AUTHENTIFIE = 'Non authentifié';

interface Compte {
  id: string;
  email: string;
  nom: string;
}

function texteBlocage(minutes: number): string {
  return `Trop de tentatives. Réessaie dans ${minutes} minute(s).`;
}

/** Un jeton a la forme produite par genererJeton. Toute autre valeur est refusée sans recherche en base. */
function lireJeton(corps: unknown): string | null {
  const jeton = (corps as { jeton?: unknown } | null | undefined)?.jeton;
  return typeof jeton === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(jeton) ? jeton : null;
}

async function lienValide(empreinte: string): Promise<boolean> {
  const { rows } = await db().query(
    `SELECT 1
       FROM reinitialisations_mot_de_passe r
       JOIN users u ON u.id = r.user_id
      WHERE r.jeton_hash = $1 AND r.utilise_le IS NULL AND r.expire_le > now() AND u.actif`,
    [empreinte],
  );
  return rows.length > 0;
}

/**
 * Crée un lien pour le compte, qui remplace les liens non utilisés précédents, puis l'envoie en arrière-plan.
 * La réponse ne dépend pas de l'envoi : elle reste identique, que le compte existe ou non.
 */
async function envoyerLien(compte: Compte, journal: FastifyBaseLogger): Promise<void> {
  const { jeton, empreinte } = genererJeton();
  await db().query(`DELETE FROM reinitialisations_mot_de_passe WHERE user_id = $1 AND utilise_le IS NULL`, [compte.id]);
  await db().query(
    `INSERT INTO reinitialisations_mot_de_passe (user_id, jeton_hash, expire_le)
     VALUES ($1, $2, now() + ($3::int * interval '1 minute'))`,
    [compte.id, empreinte, DUREE_LIEN_MINUTES],
  );
  await auditer(compte.id, 'reinitialisation_demandee', null);
  envoyerCourriel(messageReinitialisation({ a: compte.email, nom: compte.nom }, lienReinitialisation(jeton))).catch(
    (err: unknown) => journal.error({ motif: (err as Error).message }, 'Lien de réinitialisation non envoyé'),
  );
}

type Consommation = { ok: true; userId: string } | { ok: false; erreur: string };

/**
 * Consomme le lien et enregistre le nouveau mot de passe dans une seule transaction.
 * Le lien n'est consommé qu'après un mot de passe conforme : une erreur de saisie ne le brûle pas.
 */
async function reinitialiserAvecLien(jeton: string, nouveau: string): Promise<Consommation> {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT r.user_id, u.email
         FROM reinitialisations_mot_de_passe r
         JOIN users u ON u.id = r.user_id
        WHERE r.jeton_hash = $1 AND r.utilise_le IS NULL AND r.expire_le > now() AND u.actif
        FOR UPDATE OF r`,
      [empreinteJeton(jeton)],
    );
    const lien = rows[0] as { user_id: string; email: string } | undefined;
    if (!lien) {
      await client.query('ROLLBACK');
      return { ok: false, erreur: MESSAGE_LIEN_INVALIDE };
    }
    const refus = verifierPolitiqueMotDePasse(nouveau, lien.email);
    if (refus) {
      await client.query('ROLLBACK');
      return { ok: false, erreur: refus };
    }
    await client.query(
      `UPDATE users SET password_hash = $2, doit_changer_mot_de_passe = false, mot_de_passe_modifie_le = now() WHERE id = $1`,
      [lien.user_id, await hacherMotDePasse(nouveau)],
    );
    await client.query(
      `UPDATE reinitialisations_mot_de_passe SET utilise_le = now() WHERE user_id = $1 AND utilise_le IS NULL`,
      [lien.user_id],
    );
    // Tous les appareils sont déconnectés, et le verrouillage de connexion de l'adresse est levé.
    await client.query(`UPDATE sessions SET revoquee_le = now() WHERE user_id = $1 AND revoquee_le IS NULL`, [lien.user_id]);
    await client.query(`DELETE FROM tentatives_connexion WHERE cle = $1`, [`courriel:${lien.email}`]);
    await client.query(
      `INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'mot_de_passe_reinitialise_par_courriel', NULL)`,
      [lien.user_id],
    );
    await client.query('COMMIT');
    return { ok: true, userId: lien.user_id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function enregistrerReinitialisation(app: FastifyInstance): void {
  app.post('/api/auth/mot-de-passe-oublie', async (req, reply) => {
    const email = (req.body as { email?: unknown } | null | undefined)?.email;
    if (typeof email !== 'string' || email.length > 200) return reply.code(400).send({ erreur: 'Données invalides' });
    const adresse = email.trim().toLowerCase();
    const cleAdresse = `reinit:demande:adresse:${adresse}`;
    const cleAppareil = `reinit:demande:appareil:${req.ip}`;
    const minutes = await blocageConnexion([cleAdresse, cleAppareil]);
    if (minutes !== null) return reply.code(429).send({ erreur: texteBlocage(minutes) });
    await enregistrerEchecConnexion([
      { cle: cleAdresse, seuil: SEUIL_DEMANDES_ADRESSE },
      { cle: cleAppareil, seuil: SEUIL_DEMANDES_APPAREIL },
    ]);

    if (!courrielConfigure()) {
      req.log.error({ manquantes: variablesSmtpManquantes() }, 'Demande de réinitialisation sans e-mail configuré');
    } else {
      const { rows } = await db().query(`SELECT id, email, nom FROM users WHERE email = $1 AND actif`, [adresse]);
      if (rows[0]) await envoyerLien(rows[0] as Compte, req.log);
    }
    return { ok: true, message: MESSAGE_DEMANDE };
  });

  app.post('/api/auth/reinitialisation/verifier', async (req, reply) => {
    const cle = `reinit:verification:appareil:${req.ip}`;
    const minutes = await blocageConnexion([cle]);
    if (minutes !== null) return reply.code(429).send({ erreur: texteBlocage(minutes) });
    await enregistrerEchecConnexion([{ cle, seuil: SEUIL_VERIFICATIONS }]);
    const jeton = lireJeton(req.body);
    return { valide: jeton !== null && (await lienValide(empreinteJeton(jeton))) };
  });

  app.post('/api/auth/reinitialiser', async (req, reply) => {
    const cle = `reinit:remise:appareil:${req.ip}`;
    const minutes = await blocageConnexion([cle]);
    if (minutes !== null) return reply.code(429).send({ erreur: texteBlocage(minutes) });
    await enregistrerEchecConnexion([{ cle, seuil: SEUIL_REMISES }]);
    const jeton = lireJeton(req.body);
    if (jeton === null) return reply.code(400).send({ erreur: MESSAGE_LIEN_INVALIDE });
    const nouveau = (req.body as { nouveauMotDePasse?: unknown } | null | undefined)?.nouveauMotDePasse;
    if (typeof nouveau !== 'string') return reply.code(400).send({ erreur: 'Données invalides' });
    const resultat = await reinitialiserAvecLien(jeton, nouveau);
    if (!resultat.ok) return reply.code(400).send({ erreur: resultat.erreur });
    return { ok: true };
  });

  // Réservé au propriétaire : sert à vérifier l'envoi depuis les réglages, sans jamais afficher de valeur secrète.
  app.get('/api/auth/courriel-statut', async (req, reply) => {
    const s = req.session;
    if (!s) return reply.code(401).send({ erreur: NON_AUTHENTIFIE });
    if (!s.proprietaire) return reply.code(403).send({ erreur: REQUIS_PROPRIETAIRE });
    const manquantes = variablesSmtpManquantes();
    return { configure: manquantes.length === 0, manquantes };
  });

  app.post('/api/auth/courriel-test', async (req, reply) => {
    const s = req.session;
    if (!s) return reply.code(401).send({ erreur: NON_AUTHENTIFIE });
    if (!s.proprietaire) return reply.code(403).send({ erreur: REQUIS_PROPRIETAIRE });
    const cle = `reinit:test:compte:${s.userId}`;
    const minutes = await blocageConnexion([cle]);
    if (minutes !== null) return reply.code(429).send({ erreur: texteBlocage(minutes) });
    await enregistrerEchecConnexion([{ cle, seuil: SEUIL_TESTS }]);
    if (!courrielConfigure()) {
      return reply.code(400).send({
        erreur: `Envoi impossible : variables manquantes (${variablesSmtpManquantes().join(', ')}).`,
      });
    }
    try {
      await envoyerCourriel(messageTest({ a: s.email, nom: s.nom }));
    } catch (err) {
      return reply.code(502).send({ erreur: (err as Error).message });
    }
    await auditer(s.userId, 'courriel_test_envoye', null);
    return { ok: true };
  });
}
