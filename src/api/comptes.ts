// Comptes et mots de passe : changement de son propre mot de passe, gestion des comptes par les administrateurs
// et journal de sécurité. Chaque action sensible est tracée dans audit_logs, sans jamais y écrire de mot de passe.
import type { FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import { auditer } from '../lib/audit';
import {
  adresseValide, estRole, genererMotDePasseTemporaire, LONGUEUR_MAX_MOT_DE_PASSE, verifierPolitiqueMotDePasse,
} from '../lib/securite';
import {
  blocageConnexion, creerSession, effacerEchecsConnexion, enregistrerEchecConnexion, hacherMotDePasse,
  revoquerSessionsDuCompte, SEUIL_COMPTE, verifierMotDePasse, type SessionCourante,
} from './auth';
import { poserCookieSession } from './protection';
import { courrielConfigure, envoyerCourriel } from '../lib/courriel';
import { messageAdresseModifiee } from '../lib/reinitialisation';

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nomValide = (nom: string): boolean => nom.length >= 2 && nom.length <= 100;
/** Message commun : seul le propriétaire écrit ; les autres administrateurs consultent seulement. */
const REQUIS_PROPRIETAIRE = 'Réservé au propriétaire du site.';

/**
 * Avis à l'ancienne adresse, sans retarder la réponse. Rien n'est envoyé si l'envoi n'est pas configuré,
 * et une erreur d'envoi n'est jamais montrée à la personne (l'adresse n'apparaît pas dans le journal d'erreur).
 */
function avertirAncienneAdresse(ancienne: string, nom: string): void {
  if (!courrielConfigure()) return;
  envoyerCourriel(messageAdresseModifiee({ a: ancienne, nom })).catch((err: Error) => {
    console.error(`Avis de changement d’adresse non envoyé : ${err.message}`);
  });
}

export function enregistrerComptes(app: FastifyInstance, exiger: Exiger): void {
  // Changement de son propre mot de passe : accessible même quand le changement est obligatoire.
  app.post('/api/auth/mot-de-passe', async (req, reply) => {
    const s = req.session as SessionCourante | null;
    if (!s) return reply.code(401).send({ erreur: 'Non authentifié' });
    const { actuel, nouveau } = (req.body ?? {}) as { actuel?: unknown; nouveau?: unknown };
    if (typeof actuel !== 'string' || typeof nouveau !== 'string') {
      return reply.code(400).send({ erreur: 'Données invalides' });
    }
    const cle = `compte:${s.userId}`;
    const minutes = await blocageConnexion([cle]);
    if (minutes !== null) {
      return reply.code(429).send({ erreur: `Trop de tentatives. Réessaie dans ${minutes} minute(s).` });
    }
    const u = (await db().query(`SELECT password_hash FROM users WHERE id = $1 AND actif`, [s.userId])).rows[0];
    if (!u) return reply.code(401).send({ erreur: 'Non authentifié' });
    const actuelValide = actuel.length <= LONGUEUR_MAX_MOT_DE_PASSE && (await verifierMotDePasse(actuel, u.password_hash));
    if (!actuelValide) {
      await enregistrerEchecConnexion([{ cle, seuil: SEUIL_COMPTE }]);
      return reply.code(403).send({ erreur: 'Le mot de passe actuel est incorrect.' });
    }
    await effacerEchecsConnexion(cle);
    const refus = verifierPolitiqueMotDePasse(nouveau, s.email);
    if (refus) return reply.code(400).send({ erreur: refus });
    if (await verifierMotDePasse(nouveau, u.password_hash)) {
      return reply.code(400).send({ erreur: 'Le nouveau mot de passe doit être différent de l’ancien.' });
    }
    await db().query(
      `UPDATE users SET password_hash = $2, doit_changer_mot_de_passe = false, mot_de_passe_modifie_le = now() WHERE id = $1`,
      [s.userId, await hacherMotDePasse(nouveau)],
    );
    // Tous les appareils sont déconnectés, puis une nouvelle session est ouverte sur celui-ci.
    await revoquerSessionsDuCompte(s.userId);
    await auditer(s.userId, 'mot_de_passe_modifie', s.email);
    poserCookieSession(reply, await creerSession(s.userId));
    return { ok: true, doitChangerMotDePasse: false };
  });

  // Changement de sa propre adresse e-mail : le mot de passe actuel est demandé, toutes les autres sessions sont
  // fermées, et l'ancienne adresse reçoit un avis.
  app.post('/api/auth/courriel-changer', async (req, reply) => {
    const s = req.session as SessionCourante | null;
    if (!s) return reply.code(401).send({ erreur: 'Non authentifié' });
    const { motDePasse, nouveauCourriel } = (req.body ?? {}) as { motDePasse?: unknown; nouveauCourriel?: unknown };
    if (typeof motDePasse !== 'string' || typeof nouveauCourriel !== 'string') {
      return reply.code(400).send({ erreur: 'Données invalides' });
    }
    const nouvelle = nouveauCourriel.trim().toLowerCase();
    if (!adresseValide(nouvelle)) return reply.code(400).send({ erreur: 'Adresse e-mail invalide.' });
    // Même limite que le changement de mot de passe : les mauvais mots de passe comptent ensemble.
    const cle = `compte:${s.userId}`;
    const minutes = await blocageConnexion([cle]);
    if (minutes !== null) {
      return reply.code(429).send({ erreur: `Trop de tentatives. Réessaie dans ${minutes} minute(s).` });
    }
    const u = (await db().query(`SELECT email, nom, password_hash FROM users WHERE id = $1 AND actif`, [s.userId])).rows[0];
    if (!u) return reply.code(401).send({ erreur: 'Non authentifié' });
    const motValide = motDePasse.length <= LONGUEUR_MAX_MOT_DE_PASSE && (await verifierMotDePasse(motDePasse, u.password_hash));
    if (!motValide) {
      await enregistrerEchecConnexion([{ cle, seuil: SEUIL_COMPTE }]);
      return reply.code(403).send({ erreur: 'Le mot de passe actuel est incorrect.' });
    }
    await effacerEchecsConnexion(cle);
    if (nouvelle === u.email) return reply.code(400).send({ erreur: 'C’est déjà ton adresse.' });
    try {
      await db().query(`UPDATE users SET email = $2 WHERE id = $1`, [s.userId, nouvelle]);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        return reply.code(409).send({ erreur: 'Un compte existe déjà avec cette adresse.' });
      }
      throw err;
    }
    await revoquerSessionsDuCompte(s.userId);
    await auditer(s.userId, 'courriel_modifie', nouvelle, { ancienne: u.email });
    avertirAncienneAdresse(u.email, u.nom);
    poserCookieSession(reply, await creerSession(s.userId));
    return { ok: true, email: nouvelle };
  });

  // Lecture seule pour tous les administrateurs (le propriétaire voit le même écran, avec les actions).
  app.get('/api/comptes', async (req, reply) => {
    if (!exiger(req, reply, 'administrateur')) return;
    const { rows } = await db().query(
      `SELECT id, email, nom, role, actif, proprietaire, doit_changer_mot_de_passe, last_login_at,
              mot_de_passe_modifie_le, created_at
         FROM users
        ORDER BY proprietaire DESC, created_at, email`);
    return rows;
  });

  app.post('/api/comptes', async (req, reply) => {
    const s = exiger(req, reply, 'administrateur');
    if (!s) return;
    if (!s.proprietaire) return reply.code(403).send({ erreur: REQUIS_PROPRIETAIRE });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const nom = typeof b.nom === 'string' ? b.nom.trim() : '';
    if (!adresseValide(email)) return reply.code(400).send({ erreur: 'Adresse e-mail invalide.' });
    if (!nomValide(nom)) return reply.code(400).send({ erreur: 'Le nom doit contenir entre 2 et 100 caractères.' });
    if (!estRole(b.role)) return reply.code(400).send({ erreur: 'Rôle invalide.' });
    const role = b.role;
    const temporaire = genererMotDePasseTemporaire();
    try {
      const { rows } = await db().query(
        `INSERT INTO users (email, nom, password_hash, role, doit_changer_mot_de_passe)
         VALUES ($1, $2, $3, $4, true)
         RETURNING id`,
        [email, nom, await hacherMotDePasse(temporaire), role],
      );
      await auditer(s.userId, 'compte_cree', email, { role });
      return reply.code(201).send({ id: rows[0].id, email, motDePasseTemporaire: temporaire });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        return reply.code(409).send({ erreur: 'Un compte existe déjà avec cette adresse.' });
      }
      throw err;
    }
  });

  app.patch('/api/comptes/:id', async (req, reply) => {
    const s = exiger(req, reply, 'administrateur');
    if (!s) return;
    if (!s.proprietaire) return reply.code(403).send({ erreur: REQUIS_PROPRIETAIRE });
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) return reply.code(404).send({ erreur: 'Compte introuvable.' });
    const cible = (await db().query(
      `SELECT id, email, role, actif, nom, proprietaire FROM users WHERE id = $1`, [id],
    )).rows[0];
    if (!cible) return reply.code(404).send({ erreur: 'Compte introuvable.' });
    if (cible.proprietaire) {
      return reply.code(400).send({ erreur: 'Le compte propriétaire ne peut être ni rétrogradé, ni désactivé.' });
    }

    const b = (req.body ?? {}) as { role?: unknown; actif?: unknown; nom?: unknown; email?: unknown };
    const role = b.role === undefined ? cible.role : b.role;
    const actif = b.actif === undefined ? cible.actif : b.actif;
    const nom = b.nom === undefined ? cible.nom : typeof b.nom === 'string' ? b.nom.trim() : null;
    const email = b.email === undefined ? cible.email : typeof b.email === 'string' ? b.email.trim().toLowerCase() : null;
    if (email === null || !adresseValide(email)) return reply.code(400).send({ erreur: 'Adresse e-mail invalide.' });
    if (!estRole(role)) return reply.code(400).send({ erreur: 'Rôle invalide.' });
    if (typeof actif !== 'boolean') return reply.code(400).send({ erreur: 'Statut invalide.' });
    if (nom === null || !nomValide(nom)) {
      return reply.code(400).send({ erreur: 'Le nom doit contenir entre 2 et 100 caractères.' });
    }
    if (id === s.userId && (role !== 'administrateur' || !actif)) {
      return reply.code(400).send({
        erreur: 'Tu ne peux pas retirer tes propres droits d’administrateur ni désactiver ton compte.',
      });
    }
    const retireUnAdmin = cible.role === 'administrateur' && cible.actif && (role !== 'administrateur' || !actif);
    if (retireUnAdmin) {
      const { rows } = await db().query(
        `SELECT count(*)::int AS n FROM users WHERE role = 'administrateur' AND actif AND id <> $1`,
        [id],
      );
      if (rows[0].n === 0) {
        return reply.code(400).send({ erreur: 'Il doit rester au moins un administrateur actif.' });
      }
    }
    const changeEmail = email !== cible.email;
    try {
      await db().query(
        `UPDATE users SET role = $2, actif = $3, nom = $4, email = $5 WHERE id = $1`,
        [id, role, actif, nom, email],
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        return reply.code(409).send({ erreur: 'Un compte existe déjà avec cette adresse.' });
      }
      throw err;
    }
    // Un compte désactivé, dont le rôle ou l'adresse change, perd ses sessions : l'effet est immédiat.
    if (!actif || role !== cible.role || changeEmail) await revoquerSessionsDuCompte(id);
    if (changeEmail) {
      await auditer(s.userId, 'courriel_modifie', email, {
        ancienne: cible.email, role, actif, role_precedent: cible.role, actif_precedent: cible.actif,
      });
      avertirAncienneAdresse(cible.email, cible.nom);
    } else {
      await auditer(s.userId, 'compte_modifie', cible.email, {
        role, actif, role_precedent: cible.role, actif_precedent: cible.actif,
      });
    }
    return { ok: true };
  });

  app.post('/api/comptes/:id/reinitialiser', async (req, reply) => {
    const s = exiger(req, reply, 'administrateur');
    if (!s) return;
    if (!s.proprietaire) return reply.code(403).send({ erreur: REQUIS_PROPRIETAIRE });
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) return reply.code(404).send({ erreur: 'Compte introuvable.' });
    if (id === s.userId) {
      return reply.code(400).send({ erreur: 'Pour ton propre compte, utilise « Changer mon mot de passe ».' });
    }
    const temporaire = genererMotDePasseTemporaire();
    const { rows } = await db().query(
      `UPDATE users SET password_hash = $2, doit_changer_mot_de_passe = true
        WHERE id = $1 AND NOT proprietaire
        RETURNING email`,
      [id, await hacherMotDePasse(temporaire)],
    );
    if (rows.length === 0) return reply.code(404).send({ erreur: 'Compte introuvable.' });
    await revoquerSessionsDuCompte(id);
    await auditer(s.userId, 'mot_de_passe_reinitialise', rows[0].email);
    // Le mot de passe temporaire n'est renvoyé qu'une seule fois, dans cette réponse.
    return { ok: true, motDePasseTemporaire: temporaire };
  });

  app.get('/api/journal', async (req, reply) => {
    if (!exiger(req, reply, 'administrateur')) return;
    const { rows } = await db().query(
      `SELECT j.id, j.action, j.cible, j.created_at, u.nom AS auteur
         FROM audit_logs j
         LEFT JOIN users u ON u.id = j.user_id
        ORDER BY j.created_at DESC
        LIMIT 100`);
    return rows;
  });
}
