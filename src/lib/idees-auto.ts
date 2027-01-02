// Agent d’idées : à partir des publications percées de chaque page (et du format qui surperforme), il propose des idées
// datées, avec leur pourquoi et leur objectif. Règles fixes et explicables : aucune idée n’est inventée.
// Une publication ne génère jamais deux idées (contrainte unique en base), même après relance de l’agent.
import { db, type Requete } from './db';
import { decimalFr } from './analyse';
import { estSujetDate } from './programme-semaine';
import { analyserPublication, construireReference, mediane, type LignePourReference } from './pourquoi-percee';

export const JOURS_FENETRE_IDEES = 60;
/** Au plus deux idées de publication percée par page et par passe. */
export const MAX_IDEES_PAR_PAGE = 2;
/** Pas plus de six idées agent « à faire » ouvertes par page : la boîte à idées reste lisible. */
export const MAX_IDEES_OUVERTES_PAR_PAGE = 6;
/** Un format doit avoir au moins ce nombre de publications pour être comparé. */
export const MIN_PUBLICATIONS_FORMAT = 3;
/** Un format est proposé s’il dépasse la médiane de la page d’au moins ce facteur. */
export const FACTEUR_FORMAT = 1.2;
/** Un format encore ouvert n’est jamais reproposé ; une fois fermé, il peut revenir après ce nombre de jours. */
export const JOURS_ENTRE_IDEES_FORMAT = 14;

const FUSEAU = 'Indian/Antananarivo';

export interface SourcePercee {
  postId: string;
  pageId: string;
  pageNom: string;
  publieLe: Date;
  format: string | null;
  accroche: string;
  taux: number;
  mediane: number;
  atouts: string[];
}

export interface IdeeGeneree {
  postId: string | null;
  pageId: string;
  titre: string;
  description: string;
  format: string | null;
  objectif: string;
}

const pct = (taux: number): string => `${decimalFr(taux * 100)} %`;
const fois = (r: number): string => `${decimalFr(r)} fois`;

function dateCourte(d: Date): string {
  return d.toLocaleDateString('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Titre d’une idée issue d’une publication : reprend son accroche, ou son format quand elle n’a pas de texte. */
export function titreIdeePercee(s: Pick<SourcePercee, 'accroche' | 'format'>): string {
  const propre = s.accroche.replace(/\s+/g, ' ').trim();
  if (propre === '') return `Reprendre le format « ${s.format ?? 'à compléter'} » qui a percé`;
  const lettres = Array.from(propre);
  const court = lettres.length > 60 ? `${lettres.slice(0, 59).join('').trimEnd()}…` : propre;
  return `Reprendre « ${court} »`;
}

export function descriptionIdeePercee(s: SourcePercee): string {
  const atouts = s.atouts.length > 0 ? s.atouts.join(' ; ') : 'À compléter (pas assez de publications de référence)';
  return [
    `Pourquoi elle a percé : ${pct(s.taux)} d’engagement, soit ${fois(s.taux / s.mediane)} la médiane de la page (${pct(s.mediane)}), publiée le ${dateCourte(s.publieLe)}.`,
    `Atouts relevés : ${atouts}.`,
    'À faire : préparer une publication sur un sujet proche, avec ces mêmes atouts, puis la mesurer à J+36 h et la comparer à celle-ci.',
  ].join('\n');
}

export function objectifIdeePercee(s: Pick<SourcePercee, 'taux'>): string {
  return `Au moins ${pct(s.taux)} d’engagement, soit le niveau de cette publication.`;
}

/** Idées issues des publications percées : une par publication, au plus `max` par page, les plus fortes d’abord. */
export function ideesPercees(sources: SourcePercee[], max: number = MAX_IDEES_PAR_PAGE): IdeeGeneree[] {
  const parPage = new Map<string, SourcePercee[]>();
  // Un sujet daté (Noël, météo du jour, « 29 Novambra ») ne se reprend pas : on ne le propose pas.
  for (const s of sources) if (!estSujetDate(s.accroche ?? '')) parPage.set(s.pageId, [...(parPage.get(s.pageId) ?? []), s]);
  const idees: IdeeGeneree[] = [];
  for (const groupe of parPage.values()) {
    const meilleures = [...groupe].sort((a, b) => b.taux / b.mediane - a.taux / a.mediane).slice(0, max);
    for (const s of meilleures) {
      idees.push({
        postId: s.postId,
        pageId: s.pageId,
        titre: titreIdeePercee(s),
        description: descriptionIdeePercee(s),
        format: s.format,
        objectif: objectifIdeePercee(s),
      });
    }
  }
  return idees;
}

export interface FormatPerformant {
  pageId: string;
  pageNom: string;
  format: string;
  nombre: number;
  mediane: number;
  medianePage: number;
}

/** Idée « format » : un format qui dépasse nettement la médiane de sa page mérite davantage de publications. */
export function ideeFormat(f: FormatPerformant): IdeeGeneree | null {
  if (f.nombre < MIN_PUBLICATIONS_FORMAT || f.medianePage <= 0) return null;
  if (f.mediane < FACTEUR_FORMAT * f.medianePage) return null;
  return {
    postId: null,
    pageId: f.pageId,
    titre: `Publier davantage en « ${f.format} »`,
    description: [
      `Le format « ${f.format} » atteint une médiane de ${pct(f.mediane)} d’engagement sur ${f.nombre} publications des ${JOURS_FENETRE_IDEES} derniers jours,`,
      `contre ${pct(f.medianePage)} pour l’ensemble de la page : il dépasse donc la moyenne.`,
    ].join(' '),
    format: f.format,
    objectif: `Au moins deux publications « ${f.format} » par semaine pendant quatre semaines, puis comparer la médiane à ${pct(f.mediane)}.`,
  };
}

// ---------- Base de données ----------

/**
 * Lance l’agent : lit les publications mesurées des 60 derniers jours, retient les publications percées et les formats
 * qui surperforment, et insère les idées manquantes. Idempotent : relancer ne crée pas de doublon.
 */
export async function genererIdeesAutomatiques(maintenant: Date = new Date(), q: Requete = db()): Promise<{ creees: number }> {
  const depuis = new Date(maintenant.getTime() - JOURS_FENETRE_IDEES * 86_400_000);
  const { rows } = await q.query<{
    post_id: string; page_id: string; page_nom: string; published_at: Date; format: string | null; caption: string | null; taux: number;
  }>(
    `SELECT DISTINCT ON (p.id) p.id AS post_id, p.page_id, pg.nom AS page_nom, p.published_at, p.format, p.caption,
            s.engagement_rate::float8 AS taux
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
       JOIN metric_snapshots s ON s.post_id = p.id AND s.is_final AND s.type_capture IN ('J+36h', 'import')
      WHERE p.published_at >= $1 AND s.engagement_rate IS NOT NULL
      ORDER BY p.id, s.captured_at DESC`,
    [depuis],
  );

  const parPage = new Map<string, typeof rows>();
  for (const r of rows) parPage.set(r.page_id, [...(parPage.get(r.page_id) ?? []), r]);

  const sources: SourcePercee[] = [];
  const formats: FormatPerformant[] = [];
  for (const [pageId, publications] of parPage) {
    const lignes: LignePourReference[] = publications.map((r) => ({ publieLe: new Date(r.published_at), format: r.format, taux: Number(r.taux) }));
    const ref = construireReference(lignes);
    if (ref.tauxMedian === null) continue;

    for (const r of publications) {
      const analyse = analyserPublication(
        { format: r.format, legende: r.caption, publieLe: new Date(r.published_at), likes: null, comments: null, shares: null, taux: Number(r.taux) },
        ref,
      );
      if (analyse.verdict !== 'percee') continue;
      sources.push({
        postId: r.post_id,
        pageId,
        pageNom: r.page_nom,
        publieLe: new Date(r.published_at),
        format: r.format,
        accroche: r.caption ?? '',
        taux: Number(r.taux),
        mediane: ref.tauxMedian,
        atouts: analyse.facteurs.filter((f) => f.statut === 'atout').map((f) => f.nom),
      });
    }

    const parFormat = new Map<string, number[]>();
    for (const r of publications) {
      if (!r.format) continue;
      parFormat.set(r.format, [...(parFormat.get(r.format) ?? []), Number(r.taux)]);
    }
    for (const [format, taux] of parFormat) {
      const medianeFormat = mediane(taux);
      if (medianeFormat === null) continue;
      formats.push({ pageId, pageNom: publications[0]?.page_nom ?? '', format, nombre: taux.length, mediane: medianeFormat, medianePage: ref.tauxMedian });
    }
  }

  // Au plus MAX_IDEES_OUVERTES_PAR_PAGE idées agent ouvertes par page.
  const { rows: ouvertes } = await q.query<{ page_id: string; nombre: number }>(
    `SELECT page_id, count(*)::int AS nombre FROM ideas WHERE origine = 'agent' AND statut = 'idee' GROUP BY page_id`,
  );
  const ouvertesParPage = new Map(ouvertes.map((r) => [r.page_id, r.nombre] as const));

  // Une publication percée ne donne jamais plus d’une idée : celles qui en ont déjà une sont écartées avant le classement,
  // pour que les suivantes entrent dans le top de chaque page au lieu d’être bloquées par les anciennes.
  const { rows: dejaSources } = await q.query<{ source_post_id: string }>(
    `SELECT source_post_id FROM ideas WHERE source_post_id IS NOT NULL`,
  );
  const dejaIdee = new Set(dejaSources.map((r) => r.source_post_id));
  const candidates: IdeeGeneree[] = [...ideesPercees(sources.filter((s) => !dejaIdee.has(s.postId)))];
  // Un seul format par page et par passe : celui qui dépasse le plus la médiane de sa page.
  const meilleurFormat = new Map<string, { idee: IdeeGeneree; ratio: number }>();
  for (const f of formats) {
    const idee = ideeFormat(f);
    if (!idee) continue;
    const ratio = f.mediane / f.medianePage;
    const actuel = meilleurFormat.get(f.pageId);
    if (!actuel || ratio > actuel.ratio) meilleurFormat.set(f.pageId, { idee, ratio });
  }
  candidates.push(...[...meilleurFormat.values()].map((x) => x.idee));

  let creees = 0;
  for (const idee of candidates) {
    if ((ouvertesParPage.get(idee.pageId) ?? 0) >= MAX_IDEES_OUVERTES_PAR_PAGE) continue;
    const resultat = idee.postId
      ? await q.query(
          `INSERT INTO ideas (titre, description, page_id, format, objectif, statut, origine, source_post_id)
           VALUES ($1, $2, $3, $4, $5, 'idee', 'agent', $6)
           ON CONFLICT (source_post_id) WHERE source_post_id IS NOT NULL DO NOTHING`,
          [idee.titre, idee.description, idee.pageId, idee.format, idee.objectif, idee.postId],
        )
      : await q.query(
          `INSERT INTO ideas (titre, description, page_id, format, objectif, statut, origine)
           SELECT $1, $2, $3, $4, $5, 'idee', 'agent'
            WHERE NOT EXISTS (
              SELECT 1 FROM ideas WHERE origine = 'agent' AND page_id = $3 AND titre = $1
                AND (statut = 'idee' OR created_at > now() - make_interval(days => $6::int)))`,
          [idee.titre, idee.description, idee.pageId, idee.format, idee.objectif, JOURS_ENTRE_IDEES_FORMAT],
        );
    if ((resultat.rowCount ?? 0) > 0) {
      creees += 1;
      ouvertesParPage.set(idee.pageId, (ouvertesParPage.get(idee.pageId) ?? 0) + 1);
    }
  }
  return { creees };
}
