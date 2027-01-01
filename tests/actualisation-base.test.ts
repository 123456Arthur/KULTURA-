// Historique des mesures et actualisation automatique, sur une base locale uniquement.
// Chaque test crée ses propres pages et publications de test, puis les supprime. Aucune donnée réelle n’est lue ni modifiée.
import { afterAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { db, fermer } from '../src/lib/db';
import { chiffrer } from '../src/lib/secrets';
import { enregistrerMesure, type MesureAEnregistrer } from '../src/lib/mesures';
import { actualiserPublications } from '../src/worker/actualisation';
import { MetaApiError, type MetriquesPost } from '../src/worker/meta';

const BASE_LOCALE = Boolean(process.env.DATABASE_URL)
  && ['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL as string).hostname);

if (!process.env.TOKEN_ENCRYPTION_KEY) process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('hex');

const HEURE = 60 * 60 * 1000;
const suffixe = randomBytes(4).toString('hex');
const idsPages: string[] = [];
const idsPosts: string[] = [];

/** Première ligne d’un résultat de test : échoue clairement si elle manque. */
function premiere<T>(lignes: T[]): T {
  if (lignes.length === 0) throw new Error('Ligne attendue absente du résultat de test.');
  return lignes[0] as T;
}

afterAll(async () => {
  if (BASE_LOCALE) {
    await db().query(`DELETE FROM mesures_publication WHERE post_id = ANY($1::uuid[])`, [idsPosts]);
    await db().query(`DELETE FROM posts WHERE id = ANY($1::uuid[])`, [idsPosts]);
    await db().query(`DELETE FROM pages WHERE id = ANY($1::uuid[])`, [idsPages]);
  }
  await fermer();
});

async function creerPage(): Promise<string> {
  const rang = idsPages.length;
  const { rows } = await db().query<{ id: string }>(
    `INSERT INTO pages (code, nom, facebook_page_id, followers_cibles, statut, token_chiffre)
     VALUES ($1, $2, $3, 1000, 'actif', $4)
     RETURNING id`,
    [
      `test-act-${suffixe}-${rang}`,
      `Test actualisation ${suffixe} ${rang}`,
      `9${suffixe}${rang}${Math.floor(Math.random() * 1e6)}`,
      chiffrer('EAAB-jeton-factice-pour-test'),
    ],
  );
  const id = premiere(rows).id;
  idsPages.push(id);
  return id;
}

async function creerPublication(pageId: string, publieLe: Date): Promise<{ id: string; postId: string }> {
  const postId = `test_${suffixe}_${idsPosts.length}_${Math.floor(Math.random() * 1e6)}`;
  const { rows } = await db().query<{ id: string }>(
    `INSERT INTO posts (post_id, page_id, published_at, capture_due_at, capture_status)
     VALUES ($1, $2, $3, $3::timestamptz + interval '36 hours', 'capturee')
     RETURNING id`,
    [postId, pageId, publieLe.toISOString()],
  );
  const id = premiere(rows).id;
  idsPosts.push(id);
  return { id, postId };
}

const mesure = (overrides: Partial<MesureAEnregistrer> = {}): MesureAEnregistrer => ({
  likes: 5,
  comments: 1,
  shares: 0,
  views: 100,
  reach: 150,
  followersAtCapture: 1000,
  engagementRate: 0.04,
  denominateurType: 'portee',
  donneesIndisponibles: [],
  ...overrides,
});

const metriquesFactices = (): MetriquesPost => ({
  likes: 10,
  comments: 2,
  shares: 1,
  views: 300,
  reach: 200,
  followersAtCapture: 1000,
  donneesIndisponibles: [],
  raw: {},
});

/** Publication parue il y a 5 jours, dont la dernière mesure date de 30 h : son délai (24 h) est écoulé. */
async function publicationDue(pageId: string, maintenant: Date) {
  const publieLe = new Date(maintenant.getTime() - 5 * 24 * HEURE);
  const publication = await creerPublication(pageId, publieLe);
  await enregistrerMesure({ id: publication.id, publieLe }, mesure(), 'capture_36h', new Date(maintenant.getTime() - 30 * HEURE));
  return publication;
}

async function nombreMesures(postUuid: string, origine?: string): Promise<number> {
  const { rows } = await db().query<{ n: number }>(
    `SELECT count(*)::int AS n FROM mesures_publication
      WHERE post_id = $1 AND ($2::text IS NULL OR origine = $2)`,
    [postUuid, origine ?? null],
  );
  return premiere(rows).n;
}

describe.skipIf(!BASE_LOCALE)('Historique des mesures (base locale)', () => {
  it('ajoute chaque mesure sans écraser les précédentes, avec son âge', async () => {
    const publieLe = new Date(Date.now() - 10 * 24 * HEURE);
    const publication = await creerPublication(await creerPage(), publieLe);

    await enregistrerMesure({ id: publication.id, publieLe }, mesure({ likes: 3 }), 'capture_36h', new Date(publieLe.getTime() + 36 * HEURE));
    await enregistrerMesure({ id: publication.id, publieLe }, mesure({ likes: 9 }), 'manuelle', new Date(publieLe.getTime() + 60 * HEURE));

    const { rows } = await db().query<{ age_heures: number; likes: number; origine: string }>(
      `SELECT age_heures::float8 AS age_heures, likes, origine FROM mesures_publication
        WHERE post_id = $1 ORDER BY mesure_le ASC`,
      [publication.id],
    );
    expect(rows.map((r) => r.likes)).toEqual([3, 9]);
    expect(rows.map((r) => r.age_heures)).toEqual([36, 60]);
    expect(rows.map((r) => r.origine)).toEqual(['capture_36h', 'manuelle']);
  });

  it('ne double jamais une mesure enregistrée au même instant', async () => {
    const publieLe = new Date(Date.now() - 4 * 24 * HEURE);
    const publication = await creerPublication(await creerPage(), publieLe);
    const instant = new Date(publieLe.getTime() + 36 * HEURE);

    await enregistrerMesure({ id: publication.id, publieLe }, mesure(), 'capture_36h', instant);
    await enregistrerMesure({ id: publication.id, publieLe }, mesure(), 'capture_36h', instant);

    expect(await nombreMesures(publication.id)).toBe(1);
  });
});

describe.skipIf(!BASE_LOCALE)('Actualisation automatique (base locale)', () => {
  it('ne remesure que les publications dont le délai est écoulé, et les marque « actualisation »', async () => {
    const maintenant = new Date();
    const pageId = await creerPage();
    const due = await publicationDue(pageId, maintenant);
    // Publication du même âge, mais mesurée il y a 2 h : son délai court encore.
    const recente = await creerPublication(pageId, new Date(maintenant.getTime() - 5 * 24 * HEURE));
    await enregistrerMesure(
      { id: recente.id, publieLe: new Date(maintenant.getTime() - 5 * 24 * HEURE) },
      mesure(),
      'capture_36h',
      new Date(maintenant.getTime() - 2 * HEURE),
    );

    const bilan = await actualiserPublications({
      maintenant,
      pagesCibles: [pageId],
      plafondParHeure: 100000,
      limite: 10,
      lire: async () => metriquesFactices(),
    });

    expect(bilan).toEqual({ choisies: 1, mesurees: 1, echecs: 0, arret: null });
    expect(await nombreMesures(due.id, 'actualisation')).toBe(1);
    expect(await nombreMesures(recente.id, 'actualisation')).toBe(0);

    const { rows } = await db().query<{ engagement_rate: number; denominateur_type: string }>(
      `SELECT engagement_rate::float8 AS engagement_rate, denominateur_type FROM mesures_publication
        WHERE post_id = $1 AND origine = 'actualisation'`,
      [due.id],
    );
    // (10 j’aime + 2 commentaires + 1 partage) / 1 000 abonnés = 1,3 %.
    const ligne = premiere(rows);
    expect(ligne.engagement_rate).toBeCloseTo(0.013, 4);
    expect(ligne.denominateur_type).toBe('abonnes');
  });

  it('s’arrête quand le temps de la passe est écoulé, sans rien perdre', async () => {
    const maintenant = new Date();
    const pageId = await creerPage();
    const due = await publicationDue(pageId, maintenant);
    const bilan = await actualiserPublications({
      maintenant,
      pagesCibles: [pageId],
      plafondParHeure: 100000,
      limite: 10,
      echeance: Date.now() - 1,
      lire: async () => metriquesFactices(),
    });
    expect(bilan.mesurees).toBe(0);
    expect(bilan.arret).toMatch(/Temps de la passe écoulé/);
    expect(await nombreMesures(due.id, 'actualisation')).toBe(0);
  });

  it('n’actualise rien avec un plafond horaire nul', async () => {
    const maintenant = new Date();
    const pageId = await creerPage();
    const due = await publicationDue(pageId, maintenant);

    const bilan = await actualiserPublications({
      maintenant,
      pagesCibles: [pageId],
      plafondParHeure: 0,
      lire: async () => metriquesFactices(),
    });

    expect(bilan.mesurees).toBe(0);
    expect(await nombreMesures(due.id, 'actualisation')).toBe(0);
  });

  it('une erreur de droits n’arrête que la page concernée', async () => {
    const maintenant = new Date();
    const pageRefusee = await creerPage();
    const pageSaine = await creerPage();
    const refusee = await publicationDue(pageRefusee, maintenant);
    const saine = await publicationDue(pageSaine, maintenant);

    const bilan = await actualiserPublications({
      maintenant,
      pagesCibles: [pageRefusee, pageSaine],
      plafondParHeure: 100000,
      lire: async (postId) => {
        if (postId === refusee.postId) throw new MetaApiError('Accès refusé', 403, true);
        return metriquesFactices();
      },
    });

    expect(bilan.arret).toBeNull();
    expect(bilan.echecs).toBe(1);
    expect(bilan.mesurees).toBe(1);
    expect(await nombreMesures(refusee.id, 'actualisation')).toBe(0);
    expect(await nombreMesures(saine.id, 'actualisation')).toBe(1);
  });

  it('une erreur passagère de Meta arrête la passe, qui reprendra à la suivante', async () => {
    const maintenant = new Date();
    const pageId = await creerPage();
    const premiere = await publicationDue(pageId, maintenant);
    const seconde = await publicationDue(pageId, maintenant);

    const bilan = await actualiserPublications({
      maintenant,
      pagesCibles: [pageId],
      plafondParHeure: 100000,
      lire: async () => {
        throw new MetaApiError('Meta indisponible', 503, false);
      },
    });

    expect(bilan.arret).not.toBeNull();
    expect(bilan.mesurees).toBe(0);
    expect(bilan.echecs).toBe(1);
    expect(await nombreMesures(premiere.id, 'actualisation')).toBe(0);
    expect(await nombreMesures(seconde.id, 'actualisation')).toBe(0);
  });
});
