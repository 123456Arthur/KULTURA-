// Worker autonome : détecte les publications et exécute les captures à 36 h.
// Il tourne indépendamment de toute session utilisateur.
import { db, fermer } from '../lib/db';
import { dechiffrer } from '../lib/secrets';
import {
  calculerCaptureDue,
  captureEstDue,
  captureEstEnRetard,
  cleIdempotenceCapture,
  delaiRetry,
} from '../lib/capture';
import { tauxEngagement } from '../lib/calculs';
import { enregistrerMesure } from '../lib/mesures';
import { listerPublications, listerPublicationsDepuis, lireMetriquesPost, lireAbonnes, MetaApiError } from './meta';
import { traiterParGroupes } from './drainage';

/** Captures traitées en même temps : chacune attend la réponse de Meta, deux à la fois divisent cette attente par deux. */
const CAPTURES_SIMULTANEES = 2;

const INTERVALLE_DETECTION_MS = 15 * 60 * 1000;
const INTERVALLE_JOBS_MS = 30 * 1000;
const INTERVALLE_ABONNES_MS = 6 * 60 * 60 * 1000;
const LOT = 10;
const VERROU_MS = 5 * 60 * 1000;
const ID_WORKER = `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

const log = (msg: string, extra?: unknown) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), worker: ID_WORKER, msg, ...(extra ? { extra } : {}) }));

interface PageActive {
  id: string;
  code: string;
  facebook_page_id: string;
  token_chiffre: Buffer;
}

/** Pages actives avec identifiant Facebook et token. BTC ne figure jamais ici (exclusion en base). */
async function pagesCollectables(): Promise<PageActive[]> {
  const { rows } = await db().query<PageActive>(
    `SELECT id, code, facebook_page_id, token_chiffre
       FROM pages
      WHERE statut = 'actif'
        AND facebook_page_id IS NOT NULL
        AND token_chiffre IS NOT NULL
        AND lower(code) <> 'btc'`,
  );
  return rows;
}

async function alerte(type: string, pageId: string | null, postId: string | null, message: string): Promise<void> {
  await db().query(
    `INSERT INTO alerts (type, page_id, post_id, message) VALUES ($1, $2, $3, $4)`,
    [type, pageId, postId, message],
  );
}

/** Détection : enregistre chaque nouvelle publication et planifie sa capture à published_at + 36 h. */
/**
 * Lit les publications de chaque page. Une page en échec n'empêche pas les autres d'être lues :
 * le bilan indique combien de pages ont réussi, pour que la passe ne soit pas comptée à tort comme réussie.
 */
export async function detecterPublications(): Promise<{ pagesLues: number; pagesEnEchec: number }> {
  const pages = await pagesCollectables();
  let pagesLues = 0;
  let pagesEnEchec = 0;
  for (const page of pages) {
    try {
      const token = dechiffrer(page.token_chiffre);
      const publications = await listerPublications(page.facebook_page_id, token);
      for (const p of publications) {
        const publieA = new Date(p.createdTime); // ISO de Facebook, converti en UTC
        const captureDue = calculerCaptureDue(publieA);
        const { rows } = await db().query<{ id: string; inserted: boolean }>(
          `INSERT INTO posts (post_id, page_id, published_at, permalink, caption, media_url, format, capture_due_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (post_id) DO NOTHING
           RETURNING id, true AS inserted`,
          [p.id, page.id, publieA, p.permalink, p.message, p.mediaUrl, p.format, captureDue],
        );
        if (rows.length === 0) {
          // Déjà connue : l'URL de la photo est rafraîchie, les URL Facebook expirant.
          if (p.mediaUrl) await db().query(`UPDATE posts SET media_url = $2 WHERE post_id = $1`, [p.id, p.mediaUrl]);
          continue;
        }

        const postUuid = rows[0]!.id;
        const maintenant = new Date();
        const dueMaintenant = captureEstDue(captureDue, maintenant);
        await db().query(
          `INSERT INTO jobs (type, cle_idempotence, payload, run_at)
           VALUES ('capture_post', $1, $2, $3)
           ON CONFLICT (cle_idempotence) DO NOTHING`,
          [cleIdempotenceCapture(postUuid), JSON.stringify({ postUuid }), dueMaintenant ? maintenant : captureDue],
        );
        // Seule une publication récente détectée après son échéance est « tardive » : l’historique importé ne l’est pas.
        const recente = maintenant.getTime() - publieA.getTime() <= 3 * 86_400_000;
        if (dueMaintenant && recente) {
          await alerte('capture_tardive', page.id, postUuid,
            `Publication détectée après son échéance de 36 h (${p.id}) : capture immédiate, marquée en retard.`);
        }
        log('publication enregistrée', { page: page.code, post: p.id });
      }
      pagesLues += 1;
    } catch (err) {
      pagesEnEchec += 1;
      await gererErreurPermission(err, page, 'détection');
    }
  }
  return { pagesLues, pagesEnEchec };
}

/** Snapshot des abonnés de chaque page (sert à la courbe d'évolution et à la progression). */
export async function snapshotAbonnes(): Promise<void> {
  for (const page of await pagesCollectables()) {
    try {
      const abonnes = await lireAbonnes(page.facebook_page_id, dechiffrer(page.token_chiffre));
      await db().query(
        `INSERT INTO page_follower_snapshots (page_id, followers) VALUES ($1, $2)`,
        [page.id, abonnes], // NULL si indisponible : jamais 0
      );
    } catch (err) {
      await gererErreurPermission(err, page, 'lecture des abonnés');
    }
  }
}

async function gererErreurPermission(err: unknown, page: PageActive, contexte: string) {
  if (err instanceof MetaApiError && err.permanent) {
    await alerte('erreur_permission', page.id, null, `Erreur ${err.status} pendant la ${contexte} : ${err.message}`);
  }
  log(`erreur ${contexte}`, { page: page.code, error: String(err) });
}

/**
 * Réserve un lot de jobs dus. FOR UPDATE SKIP LOCKED évite que deux workers prennent le même job.
 * Récupère aussi les jobs dont le verrou a expiré (worker tombé en cours de route).
 */
async function reserverJobs(): Promise<{ id: string; cle_idempotence: string; payload: any; tentatives: number; max_tentatives: number }[]> {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT id, cle_idempotence, payload, tentatives, max_tentatives
         FROM jobs
        WHERE (statut = 'en_attente' AND run_at <= now())
           OR (statut = 'en_cours' AND verrou_expire_at < now())
        ORDER BY run_at
        FOR UPDATE SKIP LOCKED
        LIMIT $1`,
      [LOT],
    );
    if (rows.length > 0) {
      await client.query(
        `UPDATE jobs SET statut = 'en_cours', verrou_par = $1,
                verrou_expire_at = now() + ($2 || ' milliseconds')::interval, updated_at = now()
          WHERE id = ANY($3::bigint[])`,
        [ID_WORKER, String(VERROU_MS), rows.map((r) => r.id)],
      );
    }
    await client.query('COMMIT');
    return rows;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/** Exécute une capture J+36h : une seule fois, avec garde-fous. */
async function executerCapture(job: { id: string; payload: any; tentatives: number; max_tentatives: number }): Promise<void> {
  const debut = new Date();
  // Rattrapage : publication ancienne, capture immédiate, typée 'import' (jamais présentée comme une capture à 36 h).
  const rattrapage = job.payload?.rattrapage === true;
  const typeCapture = rattrapage ? 'import' : 'J+36h';
  const { rows } = await db().query(
    `SELECT p.id, p.post_id, p.capture_due_at, p.published_at, p.page_id, pg.facebook_page_id, pg.token_chiffre, pg.code
       FROM posts p JOIN pages pg ON pg.id = p.page_id
      WHERE p.id = $1`,
    [job.payload.postUuid],
  );
  const post = rows[0];
  if (!post) {
    await cloturerJob(job, 'annule', 'publication introuvable');
    return;
  }

  // Garde-fou : aucune collecte avant l'échéance.
  if (!rattrapage && !captureEstDue(new Date(post.capture_due_at), debut)) {
    await db().query(`UPDATE jobs SET statut = 'en_attente', run_at = $2, verrou_par = NULL, verrou_expire_at = NULL WHERE id = $1`,
      [job.id, post.capture_due_at]);
    return;
  }

  // Idempotence : un snapshot final existe déjà → job terminé sans appel API.
  const deja = await db().query(
    `SELECT 1 FROM metric_snapshots WHERE post_id = $1 AND type_capture = $2`,
    [post.id, typeCapture],
  );
  if (deja.rowCount && deja.rowCount > 0) {
    await cloturerJob(job, 'termine', null);
    return;
  }

  try {
    const token = dechiffrer(post.token_chiffre);
    const m = await lireMetriquesPost(post.post_id, token, post.facebook_page_id);
    const eng = tauxEngagement(m, m.reach, m.followersAtCapture);
    const enRetard = !rattrapage && captureEstEnRetard(new Date(post.capture_due_at), debut);

    await db().query(
      `INSERT INTO metric_snapshots
         (post_id, type_capture, likes, comments, shares, views, reach, followers_at_capture,
          engagement_rate, denominateur_type, donnees_indisponibles, is_final, raw_response)
       VALUES ($1,$12,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,$11)
       ON CONFLICT (post_id, type_capture) DO NOTHING`,
      [post.id, m.likes, m.comments, m.shares, m.views, m.reach, m.followersAtCapture,
       eng.engagementRate, eng.denominateurType, m.donneesIndisponibles, JSON.stringify(m.raw), typeCapture],
    );
    // Historique : la mesure à 36 h (ou l’import) entre aussi dans l’évolution de la publication.
    await enregistrerMesure({ id: post.id, publieLe: new Date(post.published_at) }, {
      likes: m.likes, comments: m.comments, shares: m.shares, views: m.views, reach: m.reach,
      followersAtCapture: m.followersAtCapture, engagementRate: eng.engagementRate,
      denominateurType: eng.denominateurType, donneesIndisponibles: m.donneesIndisponibles,
    }, rattrapage ? 'import' : 'capture_36h', new Date());
    await db().query(
      `UPDATE posts SET capture_status = $2, captured_at = now() WHERE id = $1`,
      [post.id, enRetard ? 'capturee_en_retard' : 'capturee'],
    );
    await cloturerJob(job, 'termine', null, 'succes');
  } catch (err) {
    await gererEchecCapture(job, post, err);
  }
}

async function gererEchecCapture(job: any, post: any, err: unknown): Promise<void> {
  const message = String(err instanceof Error ? err.message : err);
  const tentatives = job.tentatives + 1;

  if (err instanceof MetaApiError && err.permanent) {
    await cloturerJob(job, 'echec', message, 'echec', tentatives);
    await db().query(`UPDATE posts SET capture_status = 'echec_definitif' WHERE id = $1`, [post.id]);
    await alerte('erreur_permission', post.page_id, post.id, `Erreur ${err.status} : ${message}`);
    return;
  }

  const delai = delaiRetry(tentatives);
  if (delai === null || tentatives >= job.max_tentatives) {
    await cloturerJob(job, 'echec', message, 'echec', tentatives);
    await db().query(`UPDATE posts SET capture_status = 'echec_definitif' WHERE id = $1`, [post.id]);
    await alerte('collecte_echouee', post.page_id, post.id, `Collecte échouée définitivement : ${message}`);
    return;
  }

  await db().query(
    `UPDATE jobs SET statut = 'en_attente', tentatives = $2, erreur = $3, run_at = now() + ($4 || ' milliseconds')::interval,
            verrou_par = NULL, verrou_expire_at = NULL, updated_at = now()
      WHERE id = $1`,
    [job.id, tentatives, message, String(delai)],
  );
  await db().query(`UPDATE posts SET capture_status = 'en_retry' WHERE id = $1`, [post.id]);
  await alerte('collecte_en_retry', post.page_id, post.id, `Nouvelle tentative prévue (${tentatives}) : ${message}`);
}

async function cloturerJob(job: any, statut: 'termine' | 'echec' | 'annule', erreur: string | null,
  resultat: 'succes' | 'echec' | 'partiel' = 'succes', tentatives = job.tentatives): Promise<void> {
  await db().query(
    `UPDATE jobs SET statut = $2, erreur = $3, tentatives = $4, verrou_par = NULL, verrou_expire_at = NULL, updated_at = now()
      WHERE id = $1`,
    [job.id, statut, erreur, tentatives],
  );
  await db().query(
    `INSERT INTO job_runs (job_id, type, statut, tentative, erreur, started_at, finished_at)
     VALUES ($1, 'capture_post', $2, $3, $4, now(), now())`,
    [job.id, resultat === 'succes' ? 'succes' : 'echec', tentatives, erreur],
  );
}

export async function traiterLot(): Promise<void> {
  const jobs = await reserverJobs();
  for (const job of jobs) {
    try {
      await executerCapture(job as any);
    } catch (err) {
      log('erreur inattendue sur job', { job: job.id, error: String(err) });
    }
  }
}

async function main(): Promise<void> {
  log('démarrage du worker');
  let dernierePassageDetection = 0;
  let dernierSnapshotAbonnes = 0;

  const boucle = async () => {
    try {
      if (Date.now() - dernierePassageDetection >= INTERVALLE_DETECTION_MS) {
        dernierePassageDetection = Date.now();
        await detecterPublications();
      }
      if (Date.now() - dernierSnapshotAbonnes >= INTERVALLE_ABONNES_MS) {
        dernierSnapshotAbonnes = Date.now();
        await snapshotAbonnes();
      }
      await traiterLot();
    } catch (err) {
      log('erreur de boucle', { error: String(err) });
    }
  };

  await boucle();
  const timer = setInterval(boucle, INTERVALLE_JOBS_MS);

  const arreter = async () => {
    clearInterval(timer);
    await fermer();
    process.exit(0);
  };
  process.on('SIGINT', arreter);
  process.on('SIGTERM', arreter);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

/** Traite les captures lot par lot, jusqu'à épuisement des jobs dus ou jusqu'au budget de temps. */
export async function traiterJusquaVide(budgetMs: number): Promise<number> {
  const debut = Date.now();
  let traites = 0;
  while (Date.now() - debut < budgetMs) {
    const jobs = await reserverJobs();
    if (jobs.length === 0) break;
    traites += await traiterParGroupes(jobs, CAPTURES_SIMULTANEES, async (job) => {
      try {
        await executerCapture(job as any);
        return 1;
      } catch (err) {
        log('erreur inattendue sur job', { job: job.id, error: String(err) });
        return 0;
      }
    });
  }
  return traites;
}

export interface ResultatRattrapage {
  page: string;
  depuis: string;
  trouvees: number;
  nouvelles: number;
  deja_connues: number;
}

/** Importe les publications publiées depuis une date. Idempotent : une publication déjà connue n'est jamais doublonnée. */
export async function rattraperHistorique(page: PageActive, depuis: Date): Promise<ResultatRattrapage> {
  const token = dechiffrer(page.token_chiffre);
  const publications = await listerPublicationsDepuis(page.facebook_page_id, token, depuis);
  let nouvelles = 0;
  for (const p of publications) {
    const publieA = new Date(p.createdTime);
    const { rows } = await db().query<{ id: string }>(
      `INSERT INTO posts (post_id, page_id, published_at, permalink, caption, media_url, format, capture_due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (post_id) DO NOTHING
       RETURNING id`,
      [p.id, page.id, publieA, p.permalink, p.message, p.mediaUrl, p.format, calculerCaptureDue(publieA)],
    );
    if (rows.length === 0) {
      if (p.mediaUrl) await db().query(`UPDATE posts SET media_url = $2 WHERE post_id = $1`, [p.id, p.mediaUrl]);
      continue;
    }
    nouvelles++;
    const postUuid = rows[0]!.id;
    await db().query(
      `INSERT INTO jobs (type, cle_idempotence, payload, run_at)
       VALUES ('capture_post', $1, $2, now())
       ON CONFLICT (cle_idempotence) DO NOTHING`,
      [cleIdempotenceCapture(postUuid), JSON.stringify({ postUuid, rattrapage: true })],
    );
  }
  log('rattrapage terminé', { page: page.code, trouvees: publications.length, nouvelles });
  return {
    page: page.code,
    depuis: depuis.toISOString(),
    trouvees: publications.length,
    nouvelles,
    deja_connues: publications.length - nouvelles,
  };
}

/** Rattrapage de toutes les pages collectables (BTC exclue). Une erreur sur une page n'arrête pas les autres. */
export async function rattraperTout(depuis: Date): Promise<{ depuis: string; pages: ResultatRattrapage[]; erreurs: string[]; captures_traitees: number }> {
  const pages: ResultatRattrapage[] = [];
  const erreurs: string[] = [];
  for (const page of await pagesCollectables()) {
    try {
      pages.push(await rattraperHistorique(page, depuis));
    } catch (err) {
      erreurs.push(`${page.code} : ${err instanceof Error ? err.message : 'erreur inconnue'}`);
    }
  }
  // Les captures d'import sont traitées tout de suite, dans la limite de 5 minutes ; le reste part à la passe suivante.
  const captures_traitees = await traiterJusquaVide(5 * 60 * 1000);
  return { depuis: depuis.toISOString(), pages, erreurs, captures_traitees };
}
