// Cap 2027 : plan de croissance des 7 pages vers leur objectif d'abonnés.
// Lecture : tout lecteur. BTC est exclue. Aucun token ni responsable n'est renvoyé.
import type { FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import type { PointAbonnes } from '../lib/analyse';
import {
  analyserPublication, calculerObjectifPlan, cadenceConseillee, leviersDeCroissance, partenaireCollaboration,
  partVideoConseillee, trajectoire, PAGES_ACTUALITES, type PublicationPlan,
} from '../lib/plan-croissance';

import { premiereLigne } from '../lib/atelier';
import { VERSION_PROGRAMME, construireProgramme, lundiAProgrammer } from '../lib/programme-semaine';
import { ajouterJours } from '../lib/analyse';
import { fixerProgramme, lireProgrammeFixe, mettreAJourProgramme } from '../lib/programme-fixe';
import { objectifDeLaSemaine } from '../lib/rythme';
import { creerCacheExport } from '../lib/export-cache';
import { lundiDe } from '../lib/debrief';
import type { CapExport, ProgrammeExport } from '../lib/export-donnees';

const FUSEAU = 'Indian/Antananarivo';

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;

export type PageContexte = {
  id: string; code: string; nom: string; followers_cibles: number | null; date_cible: string | null; a_photo_profil: boolean;
};

/** Tout ce que le Cap, le programme, le débrief et le tableau de bord partagent : pages, relevés par jour, plans. */
export async function chargerContexte() {
  const aujourdHui = (await db().query<{ j: string }>(`SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS j`, [FUSEAU])).rows[0]?.j as string;
  const { rows: pages } = await db().query<PageContexte>(
    `SELECT p.id, p.code, p.nom, p.followers_cibles, to_char(p.date_cible, 'YYYY-MM-DD') AS date_cible,
            EXISTS (SELECT 1 FROM medias m WHERE m.page_id = p.id AND m.kind = 'profil') AS a_photo_profil
       FROM pages p WHERE lower(p.code) <> 'btc' AND lower(p.nom) NOT LIKE 'btc%' ORDER BY p.nom`,
  );
  const ids = pages.map((p) => p.id);

  // Un relevé d'abonnés par jour : le dernier de la journée (heure de Madagascar).
  const { rows: releves } = await db().query<{ page_id: string; jour: string; followers: number }>(
    `SELECT DISTINCT ON (page_id, jour) page_id, jour, followers FROM (
       SELECT page_id, to_char(captured_at AT TIME ZONE $2, 'YYYY-MM-DD') AS jour, followers, captured_at
         FROM page_follower_snapshots WHERE page_id = ANY($1::uuid[]) AND followers IS NOT NULL) s
      ORDER BY page_id, jour, captured_at DESC`,
    [ids, FUSEAU],
  );
  const series = new Map<string, PointAbonnes[]>();
  for (const r of releves) {
    const liste = series.get(r.page_id) ?? [];
    liste.push({ jour: r.jour, abonnes: Number(r.followers) });
    series.set(r.page_id, liste);
  }

  const { rows: pubs } = await db().query<{ page_id: string; jour: string; heure: number; format: string | null; texte: string; shares: number | null }>(
    `SELECT p.page_id, to_char(p.published_at AT TIME ZONE $2, 'YYYY-MM-DD') AS jour,
            EXTRACT(HOUR FROM p.published_at AT TIME ZONE $2)::int AS heure, p.format, COALESCE(p.caption, '') AS texte, m.shares
       FROM posts p
       LEFT JOIN LATERAL (
         SELECT ms.shares FROM metric_snapshots ms
          WHERE ms.post_id = p.id AND ms.type_capture IN ('J+36h', 'import')
          ORDER BY (ms.type_capture = 'J+36h') DESC, ms.captured_at DESC LIMIT 1
       ) m ON true
      WHERE p.page_id = ANY($1::uuid[]) AND p.published_at >= now() - interval '29 days'`,
    [ids, FUSEAU],
  );
  const publications = new Map<string, PublicationPlan[]>();
  for (const r of pubs) {
    const liste = publications.get(r.page_id) ?? [];
    liste.push({ jour: r.jour, heure: Number(r.heure), format: r.format, texte: r.texte, partages: r.shares === null ? null : Number(r.shares) });
    publications.set(r.page_id, liste);
  }

  const objectifs = pages.map((p) => ({ page: p, objectif: calculerObjectifPlan(series.get(p.id) ?? [], p.followers_cibles, p.date_cible, aujourdHui) }));
  const tailles = objectifs.map(({ page, objectif }) => ({ code: page.code, nom: page.nom, actuel: objectif.actuel }));

  const plans = objectifs.map(({ page, objectif }) => {
    const pub = analyserPublication(publications.get(page.id) ?? [], aujourdHui);
    const enRetard = objectif.verdict === 'en_retard' || objectif.verdict === 'a_accelerer';
    const partenaire = enRetard ? partenaireCollaboration(page.code, tailles) : null;
    return {
      partenaire,
      code: page.code,
      nom: page.nom,
      actualite: PAGES_ACTUALITES.has(page.code),
      objectif,
      publication: pub,
      cadenceConseillee: cadenceConseillee(page.code, objectif.actuel),
      partVideoConseillee: partVideoConseillee(objectif.ambition),
      leviers: leviersDeCroissance({
        code: page.code, nom: page.nom, objectif, pub,
        pagePourCollaborer: partenaire,
      }),
      trajectoire: trajectoire(series.get(page.id) ?? [], objectif, aujourdHui),
    };
  });
  return { aujourdHui, plans, pages, series };
}

const cacheVerdicts = creerCacheExport<Map<string, string>>(5 * 60_000);
const cacheRythmes = creerCacheExport<Map<string, number | null>>(5 * 60_000);

/** Verdict de l'objectif de chaque page (code → verdict), gardé 5 minutes : le statut affiché par la liste des pages et la fiche. */
export async function verdictsDesPages(): Promise<Map<string, string>> {
  return cacheVerdicts.obtenir('verdicts', async () => {
    const { plans } = await chargerPlans();
    return new Map(plans.map((p) => [p.code, p.objectif.verdict as string]));
  });
}

/** Part du rythme requis tenue ces 30 derniers jours, par page (même cache que les verdicts) : sert à la note sur 100. */
export async function rythmesDesPages(): Promise<Map<string, number | null>> {
  return cacheRythmes.obtenir('rythmes', async () => {
    const { plans } = await chargerPlans();
    return new Map(plans.map((p) => [p.code, p.objectif.rythmeTenu ?? null]));
  });
}

export async function chargerPlans() {
  const { aujourdHui, plans, series } = await chargerContexte();
  return { aujourdHui, plans, series };
}

/** Mesure retenue d'une publication : la capture à 36 h, sinon l'import. */
const MESURE = `JOIN LATERAL (
    SELECT ms.likes, ms.comments, ms.shares FROM metric_snapshots ms
     WHERE ms.post_id = p.id AND ms.type_capture IN ('J+36h', 'import') AND ms.likes IS NOT NULL AND ms.comments IS NOT NULL
     ORDER BY (ms.type_capture = 'J+36h') DESC, ms.captured_at DESC LIMIT 1
  ) m ON true`;

/** Semaine d'un programme : « courante » (lundi de cette semaine), « prochaine » (lundi suivant),
 *  ou « a_programmer » (le lundi, c'est cette semaine ; les autres jours, la suivante). */
export type SemaineProgramme = 'courante' | 'prochaine' | 'a_programmer';

/** Semaine ouverte par défaut à l'écran Programme : celle en cours, sauf le dimanche (la suivante). */
export function semaineAffichee(aujourdHui: string): SemaineProgramme {
  return new Date(`${aujourdHui}T00:00:00Z`).getUTCDay() === 0 ? 'prochaine' : 'courante';
}

export function lundiDuProgramme(aujourdHui: string, semaine: SemaineProgramme): string {
  if (semaine === 'courante') return lundiDe(aujourdHui);
  if (semaine === 'prochaine') return ajouterJours(lundiDe(aujourdHui), 7);
  return lundiAProgrammer(aujourdHui);
}

/** Programme de la semaine d'une page, calculé sur ses propres résultats. Null si la page n'existe pas (ou BTC). */
export async function chargerProgramme(
  code: string,
  precharge?: Awaited<ReturnType<typeof chargerPlans>>,
  semaine: SemaineProgramme = 'a_programmer',
) {
  if (code.trim().toLowerCase() === 'btc') return null;
  const { aujourdHui, plans, series } = precharge ?? await chargerPlans();
  const plan = plans.find((p) => p.code === code);
  if (!plan) return null;
  const page = (await db().query<{ id: string }>(`SELECT id FROM pages WHERE code = $1`, [code])).rows[0];
  if (!page) return null;
  const lundi = lundiDuProgramme(aujourdHui, semaine);
  const entete = { page: { code: plan.code, nom: plan.nom }, verdict: plan.objectif.verdict, aujourdHui, semaine };
  // Une semaine commencée se fixe à son premier calcul : le plan copié le lundi reste vrai jusqu'au dimanche.
  // Une semaine à venir reste un aperçu, recalculé à chaque fois, jusqu'à son lundi.
  const commencee = lundi <= aujourdHui;
  const fixe = commencee ? await lireProgrammeFixe<ReturnType<typeof construireProgramme>>(page.id, lundi, VERSION_PROGRAMME) : null;
  if (fixe && fixe.version >= VERSION_PROGRAMME) return { ...entete, fixe: true, calculeLe: fixe.calculeLe, programme: fixe.contenu };

  const { rows: tranches } = await db().query<{ debut: number; n: number; mediane: number | null; heure_type: number | null }>(
    `SELECT (EXTRACT(HOUR FROM p.published_at AT TIME ZONE $2)::int / 3 * 3) AS debut, count(*)::int AS n,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY m.likes + m.comments) AS mediane,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(HOUR FROM p.published_at AT TIME ZONE $2)::int))::int AS heure_type
       FROM posts p ${MESURE}
      WHERE p.page_id = $1 AND p.published_at > now() - interval '90 days'
      GROUP BY 1`,
    [page.id, FUSEAU],
  );
  const { rows: formats } = await db().query<{ format: string; n: number; mediane: number | null }>(
    `SELECT p.format, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY m.likes + m.comments) AS mediane
       FROM posts p ${MESURE}
      WHERE p.page_id = $1 AND p.published_at > now() - interval '90 days' AND p.format IS NOT NULL
      GROUP BY 1`,
    [page.id],
  );
  const { rows: fortes } = await db().query<{ id: string; caption: string | null; format: string | null; score: number; shares: number | null; permalink: string | null; published_at: Date }>(
    `SELECT p.id, p.caption, p.format, (m.likes + m.comments)::int AS score, m.shares, p.permalink, p.published_at
       FROM posts p ${MESURE}
      WHERE p.page_id = $1 AND p.published_at > now() - interval '60 days' AND COALESCE(p.caption, '') <> ''
      ORDER BY score DESC, p.published_at DESC LIMIT 80`,
    [page.id],
  );

  // Sujets de la semaine précédente (programme fixé) : la semaine suivante en prend d'autres d'abord.
  const precedent = await lireProgrammeFixe<ReturnType<typeof construireProgramme>>(page.id, ajouterJours(lundi, -7), VERSION_PROGRAMME);
  const sujetsRecents = (precedent?.contenu.creneaux ?? []).flatMap((c) => (c.inspiration ? [c.inspiration.id] : []));
  const programme = construireProgramme({
    nom: plan.nom,
    sujetsRecents,
    collaborationsRecues: plans.filter((p) => p.partenaire === plan.nom).map((p) => p.nom),
    aujourdHui,
    lundi,
    surLeCap: ['en_avance', 'dans_le_rythme', 'atteint'].includes(plan.objectif.verdict),
    actualite: plan.actualite,
    tresAmbitieux: plan.objectif.ambition === 'tres_ambitieux',
    videosParSemaine: plan.publication.nbVideo / 4,
    actuel: plan.objectif.actuel,
    // Objectif de la semaine : depuis les abonnés du dimanche qui la précède, le même que le Coach, le Débrief et les alertes.
    objectifSemaine: objectifDeLaSemaine(series.get(page.id) ?? [], plan.objectif.cible, plan.objectif.dateCible, lundi),
    parSemaineActuel: plan.publication.parSemaine,
    cadence: plan.cadenceConseillee,
    partenaire: plan.partenaire,
    tranches: tranches.map((t) => ({
      debut: Number(t.debut), n: Number(t.n), mediane: t.mediane === null ? null : Number(t.mediane),
      heureType: t.heure_type === null ? null : Number(t.heure_type),
    })),
    formats: formats.map((f) => ({ format: f.format, n: Number(f.n), mediane: f.mediane === null ? null : Number(f.mediane) })),
    fortes: fortes.flatMap((f) => {
      const accroche = premiereLigne(f.caption);
      return accroche ? [{
        id: String(f.id), accroche, format: f.format, score: Number(f.score),
        partages: f.shares === null ? null : Number(f.shares), lien: f.permalink, publieeAt: new Date(f.published_at).toISOString(),
      }] : [];
    }),
  });
  if (!commencee) return { ...entete, fixe: false, calculeLe: new Date().toISOString(), programme };
  if (fixe) {
    // Fixé par une version plus ancienne du calcul : les jours passés et aujourd'hui restent tels quels ; les jours à
    // venir prennent les nouvelles règles. L'objectif de la semaine ne change pas.
    const creneaux = [
      ...fixe.contenu.creneaux.filter((c) => c.jour <= aujourdHui),
      ...programme.creneaux.filter((c) => c.jour > aujourdHui),
    ];
    const compte = (f: (c: (typeof creneaux)[number]) => boolean) => creneaux.filter(f).length;
    const fusion = {
      ...programme,
      abonnesSemaine: fixe.contenu.abonnesSemaine,
      creneaux,
      total: creneaux.length,
      reels: compte((c) => c.format === 'reel' || c.format === 'collaboration'),
      albums: compte((c) => c.format === 'album'),
      photos: compte((c) => c.format === 'photo'),
    };
    const maj = await mettreAJourProgramme(page.id, lundi, fusion, VERSION_PROGRAMME);
    const retenu = maj ?? (await lireProgrammeFixe<ReturnType<typeof construireProgramme>>(page.id, lundi, VERSION_PROGRAMME)) ?? { contenu: fusion, calculeLe: new Date().toISOString() };
    return { ...entete, fixe: true, calculeLe: retenu.calculeLe, programme: retenu.contenu };
  }
  const enregistre = await fixerProgramme(page.id, lundi, programme, VERSION_PROGRAMME);
  return { ...entete, fixe: true, calculeLe: enregistre.calculeLe, programme: enregistre.contenu };
}

/** Résumé du programme de la semaine en cours : ses heures (les plus utilisées), son mélange de formats et son objectif.
 *  Le Coach et les agents s'appuient dessus, pour ne jamais conseiller d'autres heures ou d'autres formats que le Programme. */
export async function resumeProgrammeSemaine(code: string) {
  // La même semaine que l'écran Programme : celle en cours, sauf le dimanche (la suivante).
  const aujourdHui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Indian/Antananarivo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const r = await chargerProgramme(code, undefined, semaineAffichee(aujourdHui));
  if (!r) return null;
  const p = r.programme;
  // Toutes les heures du programme (de la meilleure tranche à la moins bonne), dans l'ordre de la journée.
  const compte = new Map<number, number>();
  for (const c of p.creneaux) if (c.heure !== null && c.horaire === 'fixe') compte.set(c.heure, (compte.get(c.heure) ?? 0) + 1);
  const classees = Array.isArray((p as { heures?: number[] }).heures) ? (p as { heures: number[] }).heures : [...compte.keys()];
  const heures = [...new Set(classees)].sort((a, b) => a - b);
  // La preuve de chaque heure : la phrase « Entre X h et Y h : médiane… sur N publications (90 jours). » du programme.
  const preuves = heures.map((h) => {
    const c = p.creneaux.find((x) => x.heure === h && x.horaire === 'fixe');
    const phrase = c ? c.pourquoi.split('(90 jours).')[0] : '';
    return { heure: h, preuve: phrase ? `${phrase.trim()} (90 jours).` : null };
  });
  const seDetachent = (p as { heuresSeDetachent?: boolean }).heuresSeDetachent ?? null;
  return { lundi: p.lundi, total: p.total, reels: p.reels, albums: p.albums, photos: p.photos, heures, preuves, heuresSeDetachent: seDetachent, abonnesSemaine: p.abonnesSemaine };
}

/** Fixe le programme de la semaine en cours de chaque page (appelé à chaque passe de collecte : le lundi,
 *  le programme est ainsi fixé dès la première passe, avec les chiffres du dimanche, même si personne n'ouvre le site). */
export async function fixerProgrammesDeLaSemaine(): Promise<number> {
  const plans = await chargerPlans();
  let n = 0;
  for (const plan of plans.plans) {
    if (await chargerProgramme(plan.code, plans, 'courante')) n += 1;
  }
  return n;
}

/** Cap 2027 et programmes pour l'export Excel (toutes les pages, ou une seule). Une erreur n'empêche pas l'export. */
export async function donneesCapExport(page?: string): Promise<{ cap?: CapExport[]; programmes?: ProgrammeExport[] }> {
  try {
    const precharge = await chargerPlans();
    const plans = precharge.plans.filter((p) => !page || p.code === page);
    const cap: CapExport[] = plans.map((p) => ({
      code: p.code, nom: p.nom, actuel: p.objectif.actuel, cible: p.objectif.cible, dateCible: p.objectif.dateCible,
      requis: p.objectif.requis, observe: p.objectif.observe, verdict: p.objectif.verdict, projection: p.objectif.projection,
      paliers: p.objectif.paliers, leviers: p.leviers,
    }));
    const programmes: ProgrammeExport[] = [];
    for (const p of plans) {
      // La même semaine que l'écran Programme : celle en cours (fixée), sauf le dimanche (la suivante).
      const r = await chargerProgramme(p.code, precharge, semaineAffichee(precharge.aujourdHui));
      if (!r) continue;
      const g = r.programme;
      programmes.push({
        code: p.code, nom: p.nom, lundi: g.lundi, dimanche: g.dimanche, abonnesSemaine: g.abonnesSemaine,
        total: g.total, reels: g.reels, albums: g.albums, photos: g.photos,
        creneaux: g.creneaux.map((c) => ({ jour: c.jour, heure: c.heure, horaire: c.horaire, format: c.format, sujet: c.sujet, pourquoi: c.pourquoi })),
      });
    }
    return { cap, programmes };
  } catch (erreur) {
    console.error(JSON.stringify({ etape: 'export-cap', erreur: String(erreur) }));
    return {};
  }
}

export function enregistrerObjectifs(app: FastifyInstance, exiger: Exiger): void {
  app.get('/api/objectifs', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    return chargerPlans();
  });

  app.get('/api/pages/:code/programme', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { code } = req.params as { code: string };
    const { semaine } = req.query as { semaine?: string };
    const choix: SemaineProgramme = semaine === 'courante' || semaine === 'prochaine' ? semaine : 'a_programmer';
    const resultat = await chargerProgramme(code, undefined, choix);
    if (!resultat) return reply.code(404).send({ erreur: 'Page introuvable' });
    return resultat;
  });
}
