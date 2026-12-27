// Tests de bout en bout : connexion, sessions, changement de mot de passe, comptes et protections.
// Ils tournent uniquement contre une base locale (DATABASE_URL vers 127.0.0.1 ou localhost) et sont ignorés sinon :
// jamais contre la production.
// Les comptes de test (identifiés par un suffixe aléatoire) sont supprimés à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { app } from '../src/api/server';
import { hacherMotDePasse } from '../src/api/auth';
import { db, fermer } from '../src/lib/db';

const AVEC_BASE = Boolean(process.env.DATABASE_URL);
// Ces tests donnent temporairement le rôle de propriétaire à un compte de test : ils ne tournent donc
// que sur une base locale, jamais sur la base de production.
const BASE_LOCALE = AVEC_BASE && ['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL as string).hostname);
const SEL = randomBytes(4).toString('hex');
const HOTE = 'pilotage.test';
const ORIGINE = `https://${HOTE}`;
const MDP_INITIAL = 'Initial-solide-2026';
const MDP_NOUVEAU = 'Nouveau-solide-2027';
const ADMIN = `test-admin-${SEL}@exemple.test`;
const LECTEUR = `test-lecteur-${SEL}@exemple.test`;
const ADMIN_SECOND = `test-admin2-${SEL}@exemple.test`;
/** Propriétaire d'origine de la base locale, rendu à la fin des tests. */
let proprietaireAvant: string | null = null;

function cookieDe(reponse: { headers: unknown }): string | null {
  const brut = String((reponse.headers as Record<string, unknown>)['set-cookie'] ?? '');
  const debut = '__Host-session=';
  const index = brut.indexOf(debut);
  if (index === -1) return null;
  return brut.slice(index + debut.length).split(';')[0] ?? null;
}

const entete = (jeton: string) => ({ host: HOTE, origin: ORIGINE, cookie: `__Host-session=${jeton}` });

function connecter(email: string, motDePasse: string) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { host: HOTE, origin: ORIGINE },
    payload: { email, motDePasse },
  });
}

async function ouvrir(email: string, motDePasse: string): Promise<string> {
  const r = await connecter(email, motDePasse);
  const jeton = cookieDe(r);
  if (r.statusCode !== 200 || !jeton) throw new Error(`Connexion refusée (${r.statusCode})`);
  return jeton;
}

async function creerCompte(email: string, role: string, motDePasse: string, doitChanger: boolean): Promise<void> {
  await db().query(
    `INSERT INTO users (email, nom, password_hash, role, doit_changer_mot_de_passe)
     VALUES ($1, 'Compte de test', $2, $3, $4)`,
    [email, await hacherMotDePasse(motDePasse), role, doitChanger],
  );
}

async function idDe(email: string): Promise<string> {
  const { rows } = await db().query(`SELECT id FROM users WHERE email = $1`, [email]);
  return rows[0].id as string;
}

describe.skipIf(!BASE_LOCALE)('Comptes, sessions et protections (base locale)', () => {
  beforeAll(async () => {
    process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'x'.repeat(40);
    process.env.TOKEN_ENCRYPTION_KEY = process.env.TOKEN_ENCRYPTION_KEY ?? 'a'.repeat(64);
    await db().query(`DELETE FROM tentatives_connexion WHERE cle = 'ip:127.0.0.1'`);
    // Simule un administrateur existant après la migration : il doit changer son mot de passe.
    await creerCompte(ADMIN, 'administrateur', MDP_INITIAL, true);
    // Le compte de test devient le propriétaire : un seul propriétaire est autorisé par la base.
    const { rows } = await db().query(`SELECT id FROM users WHERE proprietaire`);
    proprietaireAvant = (rows[0]?.id as string | undefined) ?? null;
    await db().query(`UPDATE users SET proprietaire = false WHERE proprietaire`);
    await db().query(`UPDATE users SET proprietaire = true WHERE email = $1`, [ADMIN]);
  });

  afterAll(async () => {
    const motif = `%${SEL}%`;
    await db().query(
      `DELETE FROM audit_logs WHERE cible LIKE $1 OR user_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      [motif],
    );
    await db().query(`DELETE FROM users WHERE email LIKE $1`, [motif]);
    await db().query(`DELETE FROM tentatives_connexion WHERE cle LIKE $1 OR cle = 'ip:127.0.0.1'`, [motif]);
    if (proprietaireAvant) {
      await db().query(`UPDATE users SET proprietaire = true WHERE id = $1`, [proprietaireAvant]);
    }
    await fermer();
  });

  it('bloque une adresse après 5 échecs, même avec le bon mot de passe', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await connecter(ADMIN, 'mauvais-mot-de-passe-1')).statusCode).toBe(401);
    }
    expect((await connecter(ADMIN, MDP_INITIAL)).statusCode).toBe(429);
    await db().query(`DELETE FROM tentatives_connexion WHERE cle = $1`, [`courriel:${ADMIN}`]);
  });

  it('ouvre une session par un cookie __Host- sécurisé et signale le changement obligatoire', async () => {
    const r = await connecter(ADMIN, MDP_INITIAL);
    expect(r.statusCode).toBe(200);
    expect(r.json().doitChangerMotDePasse).toBe(true);
    const brut = String(r.headers['set-cookie']);
    expect(brut).toContain('__Host-session=');
    expect(brut).toContain('HttpOnly');
    expect(brut).toContain('Secure');
    expect(brut).toContain('SameSite=Lax');
    expect(brut).toContain('Path=/');
  });

  it('bloque les données tant que le mot de passe n’a pas été changé, mais laisse « Mon compte » ouvert', async () => {
    const jeton = await ouvrir(ADMIN, MDP_INITIAL);
    const pages = await app.inject({ method: 'GET', url: '/api/pages', headers: entete(jeton) });
    expect(pages.statusCode).toBe(403);
    expect(pages.json().code).toBe('CHANGEMENT_REQUIS');
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(jeton) })).statusCode).toBe(200);
  });

  it('refuse un mot de passe actuel faux, puis un nouveau mot de passe trop faible', async () => {
    const jeton = await ouvrir(ADMIN, MDP_INITIAL);
    const faux = await app.inject({
      method: 'POST', url: '/api/auth/mot-de-passe', headers: entete(jeton),
      payload: { actuel: 'pas-le-bon-mot-2026', nouveau: MDP_NOUVEAU },
    });
    expect(faux.statusCode).toBe(403);
    const faible = await app.inject({
      method: 'POST', url: '/api/auth/mot-de-passe', headers: entete(jeton),
      payload: { actuel: MDP_INITIAL, nouveau: 'azerty-azerty-1' },
    });
    expect(faible.statusCode).toBe(400);
  });

  it('change le mot de passe, ferme tous les appareils et ouvre une nouvelle session', async () => {
    const ancien = await ouvrir(ADMIN, MDP_INITIAL);
    const autre = await ouvrir(ADMIN, MDP_INITIAL);
    const r = await app.inject({
      method: 'POST', url: '/api/auth/mot-de-passe', headers: entete(ancien),
      payload: { actuel: MDP_INITIAL, nouveau: MDP_NOUVEAU },
    });
    expect(r.statusCode).toBe(200);
    const nouveau = cookieDe(r);
    expect(nouveau).toBeTruthy();
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(ancien) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(autre) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/pages', headers: entete(nouveau as string) })).statusCode).toBe(200);
    expect((await connecter(ADMIN, MDP_INITIAL)).statusCode).toBe(401);
    expect((await connecter(ADMIN, MDP_NOUVEAU)).statusCode).toBe(200);
  });

  it('la déconnexion ferme la session immédiatement', async () => {
    const jeton = await ouvrir(ADMIN, MDP_NOUVEAU);
    const sortie = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: entete(jeton) });
    expect(sortie.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(jeton) })).statusCode).toBe(401);
  });

  it('refuse une action modifiante envoyée depuis une autre origine, sans fermer la session', async () => {
    const jeton = await ouvrir(ADMIN, MDP_NOUVEAU);
    const refus = await app.inject({
      method: 'POST', url: '/api/auth/logout',
      headers: { host: HOTE, origin: 'https://site-malveillant.example', cookie: `__Host-session=${jeton}` },
    });
    expect(refus.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(jeton) })).statusCode).toBe(200);
  });

  it('un administrateur crée un compte ; le mot de passe temporaire doit être remplacé', async () => {
    const admin = await ouvrir(ADMIN, MDP_NOUVEAU);
    const corps = { email: LECTEUR, nom: 'Lecteur de test', role: 'lecteur' };
    const cree = await app.inject({ method: 'POST', url: '/api/comptes', headers: entete(admin), payload: corps });
    expect(cree.statusCode).toBe(201);
    const temporaire = cree.json().motDePasseTemporaire as string;
    expect(temporaire).toHaveLength(16);
    const doublon = await app.inject({ method: 'POST', url: '/api/comptes', headers: entete(admin), payload: corps });
    expect(doublon.statusCode).toBe(409);

    const connexion = await connecter(LECTEUR, temporaire);
    expect(connexion.statusCode).toBe(200);
    expect(connexion.json().doitChangerMotDePasse).toBe(true);
    const lecteur = cookieDe(connexion) as string;
    expect((await app.inject({ method: 'GET', url: '/api/pages', headers: entete(lecteur) })).statusCode).toBe(403);

    const change = await app.inject({
      method: 'POST', url: '/api/auth/mot-de-passe', headers: entete(lecteur),
      payload: { actuel: temporaire, nouveau: MDP_NOUVEAU },
    });
    expect(change.statusCode).toBe(200);
    const lecteurOk = cookieDe(change) as string;
    expect((await app.inject({ method: 'GET', url: '/api/comptes', headers: entete(lecteurOk) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/pages', headers: entete(lecteurOk) })).statusCode).toBe(200);
  });

  it('protège le dernier administrateur et le propre compte de celui qui agit', async () => {
    const admin = await ouvrir(ADMIN, MDP_NOUVEAU);
    const moi = await idDe(ADMIN);
    const desactiver = await app.inject({
      method: 'PATCH', url: `/api/comptes/${moi}`, headers: entete(admin), payload: { actif: false },
    });
    expect(desactiver.statusCode).toBe(400);
    const retirer = await app.inject({
      method: 'PATCH', url: `/api/comptes/${moi}`, headers: entete(admin), payload: { role: 'lecteur' },
    });
    expect(retirer.statusCode).toBe(400);
  });

  it('désactiver un compte coupe ses sessions ; réinitialiser impose un nouveau mot de passe', async () => {
    const admin = await ouvrir(ADMIN, MDP_NOUVEAU);
    const id = await idDe(LECTEUR);
    const lecteur = await ouvrir(LECTEUR, MDP_NOUVEAU);

    const desactive = await app.inject({
      method: 'PATCH', url: `/api/comptes/${id}`, headers: entete(admin), payload: { actif: false },
    });
    expect(desactive.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(lecteur) })).statusCode).toBe(401);
    expect((await connecter(LECTEUR, MDP_NOUVEAU)).statusCode).toBe(401);

    expect((await app.inject({
      method: 'PATCH', url: `/api/comptes/${id}`, headers: entete(admin), payload: { actif: true },
    })).statusCode).toBe(200);

    const reset = await app.inject({ method: 'POST', url: `/api/comptes/${id}/reinitialiser`, headers: entete(admin) });
    expect(reset.statusCode).toBe(200);
    const connexion = await connecter(LECTEUR, reset.json().motDePasseTemporaire as string);
    expect(connexion.statusCode).toBe(200);
    expect(connexion.json().doitChangerMotDePasse).toBe(true);
  });

  it('seul le propriétaire gère les comptes ; un autre administrateur les consulte seulement', async () => {
    const proprietaire = await ouvrir(ADMIN, MDP_NOUVEAU);
    const moi = await app.inject({ method: 'GET', url: '/api/me', headers: entete(proprietaire) });
    expect(moi.json().proprietaire).toBe(true);

    await creerCompte(ADMIN_SECOND, 'administrateur', MDP_NOUVEAU, false);
    const autre = await ouvrir(ADMIN_SECOND, MDP_NOUVEAU);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(autre) })).json().proprietaire).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/api/comptes', headers: entete(autre) })).statusCode).toBe(200);

    const cree = await app.inject({
      method: 'POST', url: '/api/comptes', headers: entete(autre),
      payload: { email: `intrus-${SEL}@exemple.test`, nom: 'Intrus', role: 'lecteur' },
    });
    expect(cree.statusCode).toBe(403);
    expect(cree.json().erreur).toBe('Réservé au propriétaire du site.');
    const id = await idDe(LECTEUR);
    expect((await app.inject({
      method: 'PATCH', url: `/api/comptes/${id}`, headers: entete(autre), payload: { actif: false },
    })).statusCode).toBe(403);
    expect((await app.inject({
      method: 'POST', url: `/api/comptes/${id}/reinitialiser`, headers: entete(autre),
    })).statusCode).toBe(403);
  });

  it('le compte propriétaire ne peut être ni désactivé, ni rétrogradé, ni réinitialisé depuis la liste', async () => {
    const proprietaire = await ouvrir(ADMIN, MDP_NOUVEAU);
    const id = await idDe(ADMIN);
    expect((await app.inject({
      method: 'PATCH', url: `/api/comptes/${id}`, headers: entete(proprietaire), payload: { actif: false },
    })).statusCode).toBe(400);
    expect((await app.inject({
      method: 'POST', url: `/api/comptes/${id}/reinitialiser`, headers: entete(proprietaire),
    })).statusCode).toBe(400);
  });

  it('le journal de sécurité enregistre les échecs de connexion et reste réservé aux administrateurs', async () => {
    const admin = await ouvrir(ADMIN, MDP_NOUVEAU);
    const journal = await app.inject({ method: 'GET', url: '/api/journal', headers: entete(admin) });
    expect(journal.statusCode).toBe(200);
    const entrees = journal.json() as { action: string; cible: string | null }[];
    expect(entrees.some((e) => e.action === 'connexion_echec' && e.cible === ADMIN)).toBe(true);
  });

  it('change sa propre adresse : mot de passe demandé, autres sessions fermées, nouvelle connexion possible', async () => {
    const ancienne = `mail-moi-${SEL}@exemple.test`;
    const nouvelle = `mail-moi2-${SEL}@exemple.test`;
    await creerCompte(ancienne, 'editeur', MDP_NOUVEAU, false);
    const jeton = await ouvrir(ancienne, MDP_NOUVEAU);
    const envoyer = (payload: Record<string, unknown>) => app.inject({
      method: 'POST', url: '/api/auth/courriel-changer', headers: entete(jeton), payload,
    });

    expect((await envoyer({ motDePasse: 'mauvais-mot-de-passe-1', nouveauCourriel: nouvelle })).statusCode).toBe(403);
    expect((await envoyer({ motDePasse: MDP_NOUVEAU, nouveauCourriel: 'pas-une-adresse' })).statusCode).toBe(400);
    expect((await envoyer({ motDePasse: MDP_NOUVEAU, nouveauCourriel: ancienne })).statusCode).toBe(400);
    expect((await envoyer({ motDePasse: MDP_NOUVEAU, nouveauCourriel: ADMIN })).statusCode).toBe(409);

    // L'adresse est normalisée (casse et espaces) avant enregistrement.
    const ok = await envoyer({ motDePasse: MDP_NOUVEAU, nouveauCourriel: `  ${nouvelle.toUpperCase()} ` });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().email).toBe(nouvelle);
    expect((await connecter(ancienne, MDP_NOUVEAU)).statusCode).toBe(401);
    expect((await connecter(nouvelle, MDP_NOUVEAU)).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: entete(jeton) })).statusCode).toBe(401);
    const { rows } = await db().query(
      `SELECT count(*)::int AS n FROM audit_logs WHERE action = 'courriel_modifie' AND cible = $1`,
      [nouvelle],
    );
    expect(rows[0].n).toBe(1);
  });

  it('le propriétaire change l’adresse d’un autre compte sans toucher à son rôle ; un administrateur ne le peut pas', async () => {
    const cible = `mail-cible-${SEL}@exemple.test`;
    const nouvelle = `mail-cible2-${SEL}@exemple.test`;
    const sansDroit = `mail-admin-${SEL}@exemple.test`;
    await creerCompte(cible, 'lecteur', MDP_NOUVEAU, false);
    await creerCompte(sansDroit, 'administrateur', MDP_NOUVEAU, false);
    const id = await idDe(cible);
    const proprietaire = await ouvrir(ADMIN, MDP_NOUVEAU);
    const administrateur = await ouvrir(sansDroit, MDP_NOUVEAU);

    const refus = await app.inject({
      method: 'PATCH', url: `/api/comptes/${id}`, headers: entete(administrateur), payload: { email: nouvelle },
    });
    expect(refus.statusCode).toBe(403);

    const reponse = await app.inject({
      method: 'PATCH', url: `/api/comptes/${id}`, headers: entete(proprietaire), payload: { email: nouvelle },
    });
    expect(reponse.statusCode).toBe(200);
    const { rows } = await db().query(`SELECT email, role FROM users WHERE id = $1`, [id]);
    expect(rows[0].email).toBe(nouvelle);
    expect(rows[0].role).toBe('lecteur');

    const doublon = await app.inject({
      method: 'PATCH', url: `/api/comptes/${id}`, headers: entete(proprietaire), payload: { email: sansDroit },
    });
    expect(doublon.statusCode).toBe(409);

    // L'adresse du propriétaire ne se change pas ici : elle passe par « Mon compte », avec son mot de passe.
    const propre = await app.inject({
      method: 'PATCH', url: `/api/comptes/${await idDe(ADMIN)}`, headers: entete(proprietaire),
      payload: { email: `autre-${SEL}@exemple.test` },
    });
    expect(propre.statusCode).toBe(400);
  });
});
