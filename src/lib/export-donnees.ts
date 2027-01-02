// Données de l'export Excel. Mêmes calculs que le tableau de bord (tableau-global.ts) et mêmes publications que le CSV.
import { db } from './db';
import { FUSEAU } from './exports';
import { manquantesReelles } from './mesure';
import { statutObjectif, type StatutPage } from './calculs';
import { calculerTableauGlobal } from './tableau-global';

/** Premier jour de l'historique suivi : tout ce qui a été collecté depuis début novembre 2026. */
export const DATE_DEBUT_EXPORT = '2026-11-01';
/** Madagascar est en UTC+3 toute l'année : l'heure locale s'obtient par un simple décalage. */
export const DECALAGE_MADAGASCAR_MS = 3 * 3600_000;
/** Nombre de publications mises en avant dans le classement (avec leurs photos). */
export const TAILLE_CLASSEMENT = 20;

/** Date décalée de l’heure de Madagascar : ses composantes UTC sont l’heure locale. */
export function heureLocale(date: Date): Date {
  return new Date(date.getTime() + DECALAGE_MADAGASCAR_MS);
}

/** Date courte JJ/MM à l’heure de Madagascar. */
export function dateCourte(date: Date): string {
  const local = heureLocale(date);
  return `${String(local.getUTCDate()).padStart(2, '0')}/${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}

export type PeriodeExport = { du: string; au: string; page: string | null };

export type PublicationExport = {
  id: string;
  page: string;
  codePage: string;
  publieeUtc: Date;
  lien: string | null;
  texte: string | null;
  format: string | null;
  statutCapture: string;
  /** Mesure prévue : publication + 36 h. Sert à annoncer quand une publication récente sera mesurée. */
  echeance: Date | null;
  likes: number | null;
  commentaires: number | null;
  partages: number | null;
  vues: number | null;
  portee: number | null;
  taux: number | null;
  baseTaux: string | null;
  abonnesCapture: number | null;
  indisponibles: string[];
  aPhoto: boolean;
};

/** Un relevé : une mesure d’une publication à un instant donné (capture à 36 h, import ou actualisation). */
export type ReleveExport = {
  publicationId: string;
  page: string;
  publieeUtc: Date;
  mesureUtc: Date;
  /** Âge de la publication au moment du relevé, en jours. */
  ageJours: number | null;
  origine: string;
  likes: number | null;
  commentaires: number | null;
  partages: number | null;
  vues: number | null;
  portee: number | null;
  abonnesCapture: number | null;
  taux: number | null;
};

export type PageExport = {
  code: string;
  nom: string;
  statut: string;
  cible: number;
  abonnes: number | null;
  progression: number | null;
  statutObjectif: StatutPage;
  publications: number;
  likes: number | null;
  commentaires: number | null;
  partages: number | null;
  tauxMoyen: number | null;
  score: number | null;
  scorePartiel: boolean;
};

export type SerieAbonnes = { code: string; nom: string; points: { date: Date; abonnes: number | null }[] };

export type AlerteExport = {
  date: Date;
  type: string;
  page: string | null;
  message: string;
  statut: string;
  resolueLe: Date | null;
};

export type Miniature = { mime: string; contenu: Buffer };

/** Cap 2027 d'une page : situation au jour de l'export (pas sur la période). */
export type CapExport = {
  code: string;
  nom: string;
  actuel: number | null;
  cible: number | null;
  dateCible: string | null;
  requis: number | null;
  observe: number | null;
  verdict: string;
  projection: number | null;
  paliers: { jour: string; abonnes: number }[];
  leviers: { niveau: string; titre: string; constat: string; action: string; repere: string }[];
};

/** Programme de la semaine à venir d'une page. */
export type ProgrammeExport = {
  code: string;
  nom: string;
  lundi: string;
  dimanche: string;
  abonnesSemaine: number | null;
  total: number;
  reels: number;
  albums: number;
  photos: number;
  creneaux: { jour: string; heure: number | null; horaire: string; format: string; sujet: string; pourquoi: string }[];
};

export type DonneesExport = {
  /** Cap 2027 et programme de la semaine : absents si le calcul a échoué (le reste du classeur reste complet). */
  cap?: CapExport[];
  programmes?: ProgrammeExport[];
  periode: PeriodeExport;
  genereLe: Date;
  pages: PageExport[];
  publications: PublicationExport[];
  /** Les relevés les plus récents des publications de la période (feuille « Évolution », au plus MAX_RELEVES_EXCEL). */
  releves?: ReleveExport[];
  /** Nombre total de relevés sur la période (tous sont dans l'export CSV « Relevés »). */
  relevesTotal?: number;
  abonnes: SerieAbonnes[];
  alertes: AlerteExport[];
  miniatures: Map<string, Miniature>;
  /** Photo de profil de la page, seulement quand l’export ne porte que sur une page. */
  profil: Miniature | null;
};

/** Date du jour à Madagascar, au format AAAA-MM-JJ. */
export function aujourdhuiMadagascar(maintenant: Date = new Date()): string {
  return new Date(maintenant.getTime() + DECALAGE_MADAGASCAR_MS).toISOString().slice(0, 10);
}

/** Bornes UTC d'une période exprimée en jours calendaires de Madagascar. */
export function bornesPeriode(periode: Pick<PeriodeExport, 'du' | 'au'>): { debut: Date; fin: Date } {
  return {
    debut: new Date(`${periode.du}T00:00:00+03:00`),
    fin: new Date(`${periode.au}T23:59:59.999+03:00`),
  };
}

/** Classement : meilleur taux d'engagement d'abord, puis le plus de J’aime, puis la plus récente. Sans taux : exclue. */
export function classerPublications(publications: PublicationExport[]): PublicationExport[] {
  return publications
    .filter((p) => p.taux !== null)
    .sort((a, b) => (b.taux ?? 0) - (a.taux ?? 0)
      || (b.likes ?? 0) - (a.likes ?? 0)
      || b.publieeUtc.getTime() - a.publieeUtc.getTime());
}

/** Relevés au plus dans la feuille « Évolution » du classeur (les plus récents). Tous sont dans l'export CSV « Relevés ». */
export const MAX_RELEVES_EXCEL = 2500;

export async function chargerDonneesExport(periode: PeriodeExport, genereLe: Date = new Date()): Promise<DonneesExport> {
  const { debut, fin } = bornesPeriode(periode);
  const filtrePage = periode.page;

  // Même note que l'écran : le rythme tenu vient de Cap 2027 (import dynamique : pas de dépendance circulaire).
  const { rythmesDesPages } = await import('../api/objectifs');
  const global = await calculerTableauGlobal(debut, fin, await rythmesDesPages().catch(() => new Map()));

  const statuts = (await db().query(
    `SELECT code, statut FROM pages WHERE lower(code) <> 'btc'`)).rows as { code: string; statut: string }[];

  const objectifs = (await db().query(
    `SELECT pg.code, o.periode_debut, o.periode_fin
       FROM objectives o
       JOIN pages pg ON pg.id = o.page_id
      WHERE lower(pg.code) <> 'btc'
      ORDER BY o.periode_debut NULLS LAST`)).rows as
    { code: string; periode_debut: Date | null; periode_fin: Date | null }[];

  const pages: PageExport[] = global.pages
    .filter((l) => !filtrePage || l.code === filtrePage)
    .map((l) => {
      const statut = statuts.find((s) => s.code === l.code)?.statut ?? 'en_attente_acces';
      const objectif = objectifs.find((o) => o.code === l.code);
      const progression: number | null = l.progression === null || l.progression === undefined ? null : Number(l.progression);
      return {
        code: l.code,
        nom: l.nom,
        statut,
        cible: Number(l.followers_cibles),
        abonnes: l.followers_actuels === null ? null : Number(l.followers_actuels),
        progression,
        statutObjectif: statutObjectif(
          progression,
          objectif?.periode_debut ? new Date(objectif.periode_debut) : null,
          objectif?.periode_fin ? new Date(objectif.periode_fin) : null,
        ),
        publications: Number(l.publications),
        likes: l.likes === null ? null : Number(l.likes),
        commentaires: l.comments === null ? null : Number(l.comments),
        partages: l.shares === null ? null : Number(l.shares),
        tauxMoyen: l.engagement === null || l.engagement === undefined ? null : Number(l.engagement),
        score: l.score === null || l.score === undefined ? null : Number(l.score),
        scorePartiel: Boolean(l.score_partiel),
      };
    })
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  // Même requête que le CSV des publications (mêmes bornes, même fuseau), avec les champs nécessaires au fichier.
  const { rows } = await db().query(
    `SELECT p.id, pg.nom AS page, pg.code AS code_page, p.published_at, p.permalink, p.caption,
            p.format, p.capture_status, p.capture_due_at, m.likes, m.comments, m.shares, m.views, m.reach,
            m.engagement_rate, m.denominateur_type, m.followers_at_capture, m.donnees_indisponibles,
            EXISTS (SELECT 1 FROM medias md WHERE md.post_id = p.id) AS a_photo
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
       LEFT JOIN metric_snapshots m ON m.post_id = p.id AND m.type_capture IN ('J+36h', 'import')
      WHERE ($1::date IS NULL OR p.published_at >= ($1::date)::timestamp AT TIME ZONE $4)
        AND ($2::date IS NULL OR p.published_at < (($2::date) + 1)::timestamp AT TIME ZONE $4)
        AND ($3::text IS NULL OR pg.code = $3)
      ORDER BY p.published_at ASC`,
    [periode.du, periode.au, filtrePage, FUSEAU],
  );

  const publications: PublicationExport[] = rows.map((r) => ({
    id: String(r.id),
    page: r.page,
    codePage: r.code_page,
    publieeUtc: new Date(r.published_at),
    lien: typeof r.permalink === 'string' && r.permalink.startsWith('https://') ? r.permalink : null,
    texte: r.caption ?? null,
    format: r.format ?? null,
    statutCapture: r.capture_status,
    echeance: r.capture_due_at ? new Date(r.capture_due_at) : null,
    likes: r.likes === null ? null : Number(r.likes),
    commentaires: r.comments === null ? null : Number(r.comments),
    partages: r.shares === null ? null : Number(r.shares),
    vues: r.views === null ? null : Number(r.views),
    portee: r.reach === null ? null : Number(r.reach),
    taux: r.engagement_rate === null ? null : Number(r.engagement_rate),
    baseTaux: r.denominateur_type === 'portee' ? 'portée' : r.denominateur_type === 'abonnes' ? 'abonnés' : null,
    abonnesCapture: r.followers_at_capture === null ? null : Number(r.followers_at_capture),
    indisponibles: manquantesReelles(r.donnees_indisponibles ?? [], {
      likes: r.likes, comments: r.comments, shares: r.shares, views: r.views, reach: r.reach,
      engagement_rate: r.engagement_rate,
    }),
    aPhoto: Boolean(r.a_photo),
  }));

  // Relevés (capture, import, actualisation) : la feuille « Évolution » montre les plus récents, au plus
  // MAX_RELEVES_EXCEL. Au-delà, le classeur ne tient plus dans la mémoire du serveur gratuit (512 Mo) :
  // tous les relevés sont dans l'export CSV « Relevés ».
  const filtreReleves = `FROM mesures_publication mp
       JOIN posts p ON p.id = mp.post_id
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
      WHERE ($1::date IS NULL OR p.published_at >= ($1::date)::timestamp AT TIME ZONE $4)
        AND ($2::date IS NULL OR p.published_at < (($2::date) + 1)::timestamp AT TIME ZONE $4)
        AND ($3::text IS NULL OR pg.code = $3)`;
  const relevesTotal = Number((await db().query(`SELECT count(*)::int AS n ${filtreReleves}`, [periode.du, periode.au, filtrePage, FUSEAU])).rows[0]?.n ?? 0);
  const { rows: lignesReleves } = await db().query(
    `SELECT * FROM (
       SELECT mp.post_id, pg.nom AS page, p.published_at, mp.mesure_le, mp.age_heures, mp.origine,
              mp.likes, mp.comments, mp.shares, mp.views, mp.reach, mp.followers_at_capture, mp.engagement_rate
         ${filtreReleves}
        ORDER BY mp.mesure_le DESC
        LIMIT $5
     ) r ORDER BY r.published_at ASC, r.mesure_le ASC`,
    [periode.du, periode.au, filtrePage, FUSEAU, MAX_RELEVES_EXCEL],
  );
  const releves: ReleveExport[] = lignesReleves.map((r) => ({
    publicationId: String(r.post_id),
    page: r.page,
    publieeUtc: new Date(r.published_at),
    mesureUtc: new Date(r.mesure_le),
    ageJours: r.age_heures === null ? null : Number(r.age_heures) / 24,
    origine: r.origine,
    likes: r.likes === null ? null : Number(r.likes),
    commentaires: r.comments === null ? null : Number(r.comments),
    partages: r.shares === null ? null : Number(r.shares),
    vues: r.views === null ? null : Number(r.views),
    portee: r.reach === null ? null : Number(r.reach),
    abonnesCapture: r.followers_at_capture === null ? null : Number(r.followers_at_capture),
    taux: r.engagement_rate === null ? null : Number(r.engagement_rate),
  }));

  const relevesAbonnes = (await db().query(
    `SELECT pg.code, pg.nom, s.captured_at, s.followers
       FROM page_follower_snapshots s
       JOIN pages pg ON pg.id = s.page_id AND lower(pg.code) <> 'btc'
      WHERE s.captured_at BETWEEN $1 AND $2 AND ($3::text IS NULL OR pg.code = $3)
      ORDER BY pg.nom, s.captured_at`,
    [debut, fin, filtrePage])).rows;

  const abonnes: SerieAbonnes[] = [];
  for (const r of relevesAbonnes) {
    let serie = abonnes.find((s) => s.code === r.code);
    if (!serie) {
      serie = { code: r.code, nom: r.nom, points: [] };
      abonnes.push(serie);
    }
    serie.points.push({ date: new Date(r.captured_at), abonnes: r.followers === null ? null : Number(r.followers) });
  }

  const alertes: AlerteExport[] = (await db().query(
    `SELECT a.type, a.message, a.statut, a.created_at, a.resolved_at, pg.nom AS page
       FROM alerts a
       LEFT JOIN pages pg ON pg.id = a.page_id
      WHERE a.created_at BETWEEN $1 AND $2 AND ($3::text IS NULL OR pg.code = $3 OR a.page_id IS NULL)
      ORDER BY a.created_at DESC`,
    [debut, fin, filtrePage])).rows.map((r) => ({
      date: new Date(r.created_at),
      type: r.type,
      page: r.page ?? null,
      message: r.message,
      statut: r.statut,
      resolueLe: r.resolved_at ? new Date(r.resolved_at) : null,
    }));

  // Photos : seulement celles du classement (quelques Ko chacune), jamais toute la base.
  const miniatures = new Map<string, Miniature>();
  const meilleures = classerPublications(publications).slice(0, TAILLE_CLASSEMENT);
  if (meilleures.length > 0) {
    const images = (await db().query(
      `SELECT m.post_id, m.mime, m.contenu FROM medias m WHERE m.post_id = ANY($1::uuid[])`,
      [meilleures.map((p) => p.id)])).rows;
    for (const i of images) miniatures.set(String(i.post_id), { mime: i.mime, contenu: i.contenu as Buffer });
  }

  let profil: Miniature | null = null;
  if (filtrePage) {
    const ligne = (await db().query(
      `SELECT md.mime, md.contenu
         FROM medias md
         JOIN pages pg ON pg.id = md.page_id AND lower(pg.code) <> 'btc'
        WHERE pg.code = $1 AND md.kind = 'profil'
        LIMIT 1`,
      [filtrePage],
    )).rows[0];
    if (ligne) profil = { mime: ligne.mime, contenu: ligne.contenu as Buffer };
  }

  return { periode, genereLe, pages, publications, releves, relevesTotal, abonnes, alertes, miniatures, profil };
}
