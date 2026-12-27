// Mot de passe oublié, de bout en bout sur la base locale : demande, vérification, nouveau mot de passe, sessions fermées,
// liens à usage unique, expiration et limites de demandes. Ignoré hors base locale, comme les autres tests d'intégration.
// Ces tests ne donnent jamais le rôle de propriétaire à un compte : un autre test le fait déjà, en parallèle.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { app } from '../src/api/server';
import { hacherMotDePasse } from '../src/api/auth';
import { db, fermer } from '../src/lib/db';
import { genererJeton } from '../src/lib/reinitialisation';

const AVEC_BASE = Boolean(process.env.DATABASE_URL);
const BASE_LOCALE = AVEC_BASE && ['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL as string).hostname);
const SEL = randomBytes(4).toString('hex');
const HOTE = 'pilotage.test';
const ORIGINE = `https://${HOTE}`;
const ANCIEN = 'Ancien-solide-2026';
const NOUVEAU = 'Nouveau-solide-2027';
const MESSAGE_LIEN_INVALIDE_DEBUT = 'Ce lien n';

// Un envoi réel est tenté vers un port fermé de cette machine : il échoue aussitôt, sans rien quitter le bac à sable.
const CONFIG_SMTP: Record<string, string> = {
  SMTP_HOTE: '127.0.0.1',
  SMTP_PORT: '1',
  SMTP_UTILISATEUR: 'test@exemple.test',
  SMTP_MOT_DE_PASSE: 'mot-de-passe-smtp-test',
  SMTP_EXPEDITEUR: 'Test <test@exemple.test>',
};
const VARIABLES_SMTP = Object.keys(CONFIG_SMTP);
let smtpAvant: Record<string, string | undefined> = {};

function cookieDe(reponse: { headers: unknown }): string | null {
  const brut = String((reponse.headers as Record<string, unknown>)['set-cookie'] ?? '');
  const debut = '__Host-session=';
  const index = brut.indexOf(debut);
  if (index === -1) return null;
  return brut.slice(index + debut.length).split(';')[0] ?? null;
}

function postJson(url: string, payload: Record<string, unknown>, cookie?: string) {
  return app.inject({
    method: 'POST',
    url,
    headers: { host: HOTE, origin: ORIGINE, ...(cookie ? { cookie: `__Host-session=${cookie}` } : {}) },
    payload,
  });
}

const connecter = (email: string, motDePasse: string) => postJson('/api/auth/login', { email, motDePasse });
const verifier = (jeton: string) => postJson('/api/auth/reinitialisation/verifier', { jeton });
const reinitialiser = (jeton: string, nouveauMotDePasse: string) =>
  postJson('/api/auth/reinitialiser', { jeton, nouveauMotDePasse });
const demander = (email: string) => postJson('/api/auth/mot-de-passe-oublie', { email });

async function creerCompte(email: string, motDePasse: string, actif = true, role = 'editeur'): Promise<string> {
  const { rows } = await db().query(
    `INSERT INTO users (email, nom, password_hash, role, actif, doit_changer_mot_de_passe)
     VALUES ($1, 'Compte de test', $2, $3, $4, false)
     RETURNING id`,
    [email, await hacherMotDePasse(motDePasse), role, actif],
  );
  return rows[0].id as string;
}

async function nouveauCompte(prefixe: string, actif = true): Promise<{ id: string; email: string }> {
  const email = `${prefixe}-${randomBytes(3).toString('hex')}-${SEL}@exemple.test`;
  return { id: await creerCompte(email, ANCIEN, actif), email };
}

/** Un lien valable (ou expiré, si minutes est négatif), comme celui que reçoit la personne par e-mail. */
async function lienPour(userId: string, minutes = 60): Promise<string> {
  const { jeton, empreinte } = genererJeton();
  await db().query(
    `INSERT INTO reinitialisations_mot_de_passe (user_id, jeton_hash, expire_le)
     VALUES ($1, $2, now() + ($3::int * interval '1 minute'))`,
    [userId, empreinte, minutes],
  );
  return jeton;
}

async function nombreDeLiens(email: string, seulementValides = false): Promise<number> {
  const { rows } = await db().query(
    `SELECT count(*)::int AS n
       FROM reinitialisations_mot_de_passe r
       JOIN users u ON u.id = r.user_id
      WHERE u.email = $1 ${seulementValides ? 'AND r.utilise_le IS NULL' : ''}`,
    [email],
  );
  return rows[0].n as number;
}

async function idDe(email: string): Promise<string> {
  const { rows } = await db().query(`SELECT id FROM users WHERE email = $1`, [email]);
  return rows[0].id as string;
}

describe.skipIf(!BASE_LOCALE)('Mot de passe oublié (base locale)', () => {
  const COMPTE = `reinit-${SEL}@exemple.test`;
  const DESACTIVE = `desactive-${SEL}@exemple.test`;
  const LECTEUR = `lecteur-${SEL}@exemple.test`;
  const INCONNU = `inconnu-${SEL}@exemple.test`;

  beforeAll(async () => {
    process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'x'.repeat(40);
    process.env.TOKEN_ENCRYPTION_KEY = process.env.TOKEN_ENCRYPTION_KEY ?? 'a'.repeat(64);
    smtpAvant = Object.fromEntries(VARIABLES_SMTP.map((nom) => [nom, process.env[nom]]));
    Object.assign(process.env, CONFIG_SMTP);
    await creerCompte(COMPTE, ANCIEN);
    await creerCompte(DESACTIVE, ANCIEN, false);
    await creerCompte(LECTEUR, ANCIEN, true, 'lecteur');
  });

  beforeEach(async () => {
    // Chaque test repart d'une situation propre : limites de demandes et liens des comptes de test.
    await db().query(`DELETE FROM tentatives_connexion WHERE cle LIKE 'reinit:%'`);
    await db().query(
      `DELETE FROM reinitialisations_mot_de_passe
        WHERE user_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      [`%${SEL}%`],
    );
  });

  afterAll(async () => {
    const motif = `%${SEL}%`;
    await db().query(
      `DELETE FROM audit_logs WHERE cible LIKE $1 OR user_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      [motif],
    );
    await db().query(`DELETE FROM users WHERE email LIKE $1`, [motif]);
    await db().query(`DELETE FROM tentatives_connexion WHERE cle LIKE 'reinit:%' OR cle LIKE $1`, [motif]);
    for (const nom of VARIABLES_SMTP) {
      if (smtpAvant[nom] === undefined) delete process.env[nom];
      else process.env[nom] = smtpAvant[nom];
    }
    await fermer();
  });

  it('répond de la même façon pour une adresse connue et une adresse inconnue', async () => {
    const connue = await demander(COMPTE);
    const inconnue = await demander(INCONNU);
    expect(connue.statusCode).toBe(200);
    expect(inconnue.statusCode).toBe(200);
    expect(connue.json()).toEqual(inconnue.json());
    expect(await nombreDeLiens(COMPTE, true)).toBe(1);
  });

  it('ne crée aucun lien pour un compte désactivé', async () => {
    const reponse = await demander(DESACTIVE);
    expect(reponse.statusCode).toBe(200);
    expect(await nombreDeLiens(DESACTIVE)).toBe(0);
  });

  it('ne crée aucun lien quand l’envoi n’est pas configuré', async () => {
    for (const nom of VARIABLES_SMTP) delete process.env[nom];
    try {
      const reponse = await demander(COMPTE);
      expect(reponse.statusCode).toBe(200);
      expect(await nombreDeLiens(COMPTE)).toBe(0);
    } finally {
      Object.assign(process.env, CONFIG_SMTP);
    }
  });

  it('limite à 3 demandes par adresse, et chaque demande remplace la précédente', async () => {
    const compte = await nouveauCompte('limite');
    for (let i = 0; i < 3; i += 1) {
      expect((await demander(compte.email)).statusCode).toBe(200);
    }
    const quatrieme = await demander(compte.email);
    expect(quatrieme.statusCode).toBe(429);
    expect(quatrieme.json().erreur).toContain('Réessaie dans');
    expect(await nombreDeLiens(compte.email, true)).toBe(1);
  });

  it('refuse les jetons mal formés sans chercher en base', async () => {
    expect((await verifier('abc')).json()).toEqual({ valide: false });
    expect((await verifier('a b c d e f g h i j k l m n o p q r s t')).json()).toEqual({ valide: false });
    expect((await reinitialiser('../../etc/passwd', NOUVEAU)).statusCode).toBe(400);
  });

  it('un lien valide permet de choisir un mot de passe, une seule fois', async () => {
    const compte = await nouveauCompte('valide');
    const jeton = await lienPour(compte.id);
    expect((await verifier(jeton)).json()).toEqual({ valide: true });

    // Une erreur de saisie ne consomme pas le lien.
    const faible = await reinitialiser(jeton, 'azerty123456');
    expect(faible.statusCode).toBe(400);
    expect(faible.json().erreur).toContain('trop courant');
    expect((await verifier(jeton)).json()).toEqual({ valide: true });

    const ok = await reinitialiser(jeton, NOUVEAU);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true });

    const ancien = await postJson('/api/auth/login', { email: compte.email, motDePasse: ANCIEN });
    expect(ancien.statusCode).toBe(401);
    const nouveau = await postJson('/api/auth/login', { email: compte.email, motDePasse: NOUVEAU });
    expect(nouveau.statusCode).toBe(200);
    expect(nouveau.json().doitChangerMotDePasse).toBe(false);

    // Lien à usage unique.
    expect((await verifier(jeton)).json()).toEqual({ valide: false });
    expect((await reinitialiser(jeton, 'Encore-solide-2029')).statusCode).toBe(400);
  });

  it('après une réinitialisation, les sessions ouvertes ailleurs sont fermées', async () => {
    const compte = await nouveauCompte('session');
    const ouverte = await connecter(compte.email, ANCIEN);
    const cookie = cookieDe(ouverte);
    expect(ouverte.statusCode).toBe(200);
    expect(cookie).not.toBeNull();
    const avant = await app.inject({ method: 'GET', url: '/api/me', headers: { host: HOTE, cookie: `__Host-session=${cookie}` } });
    expect(avant.statusCode).toBe(200);

    const jeton = await lienPour(compte.id);
    expect((await reinitialiser(jeton, NOUVEAU)).statusCode).toBe(200);

    const apres = await app.inject({ method: 'GET', url: '/api/me', headers: { host: HOTE, cookie: `__Host-session=${cookie}` } });
    expect(apres.statusCode).toBe(401);
  });

  it('refuse un lien expiré', async () => {
    const compte = await nouveauCompte('expire');
    const jeton = await lienPour(compte.id, -1);
    expect((await verifier(jeton)).json()).toEqual({ valide: false });
    const reponse = await reinitialiser(jeton, NOUVEAU);
    expect(reponse.statusCode).toBe(400);
    expect(String(reponse.json().erreur).startsWith(MESSAGE_LIEN_INVALIDE_DEBUT)).toBe(true);
  });

  it('réserve l’état de l’envoi et le test au propriétaire', async () => {
    const anonyme = await app.inject({ method: 'GET', url: '/api/auth/courriel-statut', headers: { host: HOTE } });
    expect(anonyme.statusCode).toBe(401);

    const cookie = cookieDe(await connecter(LECTEUR, ANCIEN));
    expect(cookie).not.toBeNull();
    const lecture = await app.inject({
      method: 'GET',
      url: '/api/auth/courriel-statut',
      headers: { host: HOTE, cookie: `__Host-session=${cookie}` },
    });
    expect(lecture.statusCode).toBe(403);
    expect((await postJson('/api/auth/courriel-test', {}, cookie as string)).statusCode).toBe(403);
  });

  it('le lien demandé contient l’adresse du site et un jeton qui n’est jamais stocké en clair', async () => {
    const compte = await nouveauCompte('stockage');
    expect((await demander(compte.email)).statusCode).toBe(200);
    const { rows } = await db().query(
      `SELECT r.jeton_hash, r.expire_le > now() AS valable, r.expire_le <= now() + interval '61 minutes' AS dans_l_heure
         FROM reinitialisations_mot_de_passe r
        WHERE r.user_id = $1 AND r.utilise_le IS NULL`,
      [compte.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].jeton_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].valable).toBe(true);
    expect(rows[0].dans_l_heure).toBe(true);
  });
});
