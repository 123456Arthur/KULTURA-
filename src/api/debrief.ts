// Débrief de la semaine et « muret des stands » (tour du tableau de bord).
// Lecture : tout lecteur. BTC est exclue. Aucun token ni responsable n'est renvoyé.
import type { FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import { ajouterJours } from '../lib/analyse';
import { premiereLigne } from '../lib/atelier';
import { cadenceConseillee } from '../lib/plan-croissance';
import { creerCacheExport } from '../lib/export-cache';
import {
  abonnesAu, bilanPublications, historiqueSemaines, lundiDe, marquerCreneauxFaits, resultatSemaine, semainesAuChoix, type PublicationDebrief,
} from '../lib/debrief';
import { chargerContexte, chargerProgramme } from './objectifs';

const FUSEAU = 'Indian/Antananarivo';
/** Sous ce nombre de publications mesurées, la médiane de référence n'est pas assez fiable pour comparer. */
const MIN_REFERENCE = 5;
const SEMAINES_AU_CHOIX = 8;

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;

const MESURE = `LEFT JOIN LATERAL (
    SELECT ms.likes, ms.comments, ms.shares FROM metric_snapshots ms
     WHERE ms.post_id = p.id AND ms.type_capture IN ('J+36h', 'import')
     ORDER BY (ms.type_capture = 'J+36h') DESC, ms.captured_at DESC LIMIT 1
  ) m ON true`;

export async function chargerDebrief(lundiDemande?: string) {
  const ctx = await chargerContexte();
  const { aujourdHui } = ctx;
  const semaines = semainesAuChoix(aujourdHui, SEMAINES_AU_CHOIX);
  // Par défaut, la dernière semaine complète : c'est elle que l'on débriefe le lundi.
  const lundi = lundiDemande && semaines.includes(lundiDemande) ? lundiDemande : (semaines[1] as string);
  const dimanche = ajouterJours(lundi, 6);
  const ids = ctx.pages.map((p) => p.id);

  const { rows: pubs } = await db().query<{
    id: string; page_id: string; jour: string; heure: number; format: string | null; caption: string | null;
    permalink: string | null; published_at: Date; likes: number | null; comments: number | null; shares: number | null; a_photo: boolean;
  }>(
    `SELECT p.id, p.page_id, to_char(p.published_at AT TIME ZONE $2, 'YYYY-MM-DD') AS jour,
            EXTRACT(HOUR FROM p.published_at AT TIME ZONE $2)::int AS heure, p.format, left(p.caption, 400) AS caption,
            p.permalink, p.published_at, m.likes, m.comments, m.shares,
            EXISTS (SELECT 1 FROM medias md WHERE md.post_id = p.id) AS a_photo
       FROM posts p ${MESURE}
      WHERE p.page_id = ANY($1::uuid[])
        AND (p.published_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date`,
    [ids, FUSEAU, lundi, dimanche],
  );
  const { rows: references } = await db().query<{ page_id: string; mediane: number | null; n: number }>(
    `SELECT p.page_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY m.likes + m.comments) AS mediane, count(*)::int AS n
       FROM posts p ${MESURE}
      WHERE p.page_id = ANY($1::uuid[]) AND m.likes IS NOT NULL AND m.comments IS NOT NULL
        AND (p.published_at AT TIME ZONE $2)::date >= $3::date - 90 AND (p.published_at AT TIME ZONE $2)::date < $3::date
      GROUP BY 1`,
    [ids, FUSEAU, lundi],
  );

  // Programmes fixés de la semaine et des 6 précédentes : le plan sert d'objectif et de volume prévu.
  const { rows: fixes } = await db().query<{ page_id: string; lundi: string; total: string | null; abonnes: string | null }>(
    `SELECT page_id, to_char(lundi, 'YYYY-MM-DD') AS lundi, contenu->>'total' AS total, contenu->>'abonnesSemaine' AS abonnes
       FROM programmes_semaine WHERE page_id = ANY($1::uuid[]) AND lundi BETWEEN $2::date - 42 AND $2::date`,
    [ids, lundi],
  );
  const nombreOuNull = (v: string | null) => (v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  const pages = ctx.pages.map((page) => {
    const plan = ctx.plans.find((p) => p.code === page.code);
    const serie = ctx.series.get(page.id) ?? [];
    const cible = page.followers_cibles === null ? null : Number(page.followers_cibles);
    const fixesPage = fixes.filter((f) => f.page_id === page.id);
    const objectifsFixes = new Map<string, number>();
    for (const f of fixesPage) { const a = nombreOuNull(f.abonnes); if (a !== null) objectifsFixes.set(f.lundi, a); }
    const fixeSemaine = fixesPage.find((f) => f.lundi === lundi) ?? null;
    const resultat = resultatSemaine(serie, cible, page.date_cible, lundi, aujourdHui, objectifsFixes.get(lundi) ?? null);
    const reference = references.find((r) => r.page_id === page.id);
    const mediane = reference && Number(reference.n) >= MIN_REFERENCE && reference.mediane !== null ? Number(reference.mediane) : null;
    const semaine: PublicationDebrief[] = pubs.filter((r) => r.page_id === page.id).map((r) => ({
      id: String(r.id),
      jour: r.jour,
      heure: Number(r.heure),
      format: r.format,
      score: r.likes === null || r.comments === null ? null : Number(r.likes) + Number(r.comments),
      partages: r.shares === null ? null : Number(r.shares),
      accroche: premiereLigne(r.caption),
      lien: r.permalink && /^https:\/\//.test(r.permalink) ? r.permalink : null,
      aPhoto: Boolean(r.a_photo),
      publieeAt: new Date(r.published_at).toISOString(),
    }));
    return {
      code: page.code,
      nom: page.nom,
      aPhotoProfil: page.a_photo_profil,
      resultat,
      bilan: bilanPublications(semaine, mediane),
      historique: historiqueSemaines(serie, cible, page.date_cible, lundi, 6, aujourdHui, objectifsFixes),
      cadence: cadenceConseillee(page.code, resultat.arrivee ?? plan?.objectif.actuel ?? null),
      // Publications prévues par le programme fixé de cette semaine ; null s'il n'y en avait pas.
      prevu: fixeSemaine ? nombreOuNull(fixeSemaine.total) : null,
    };
  });

  const rang = (v: string) => ({ atteint: 0, gagnee: 1, moitie: 2, perdue: 3, a_completer: 4 } as Record<string, number>)[v] ?? 5;
  pages.sort((a, b) => rang(a.resultat.verdict) - rang(b.resultat.verdict) || (b.resultat.ratio ?? -Infinity) - (a.resultat.ratio ?? -Infinity));
  const compte = (...v: string[]) => pages.filter((p) => v.includes(p.resultat.verdict)).length;
  return {
    aujourdHui,
    lundi,
    dimanche,
    enCours: lundi === semaines[0],
    semaines,
    resume: {
      gagnees: compte('gagnee', 'atteint'),
      moitie: compte('moitie'),
      perdues: compte('perdue'),
      aCompleter: compte('a_completer'),
      total: pages.length,
    },
    pages,
  };
}

/** Muret des stands : la tour des 7 pages (rythme tenu, 7 derniers jours, 4 semaines) et le programme d'aujourd'hui. */
export async function chargerMuret() {
  const ctx = await chargerContexte();
  const { aujourdHui } = ctx;
  const ids = ctx.pages.map((p) => p.id);
  const { rows: volumes } = await db().query<{ page_id: string; n: number }>(
    `SELECT page_id, count(*)::int AS n FROM posts
      WHERE page_id = ANY($1::uuid[]) AND published_at >= now() - interval '7 days' GROUP BY 1`,
    [ids],
  );
  const lundi = lundiDe(aujourdHui);
  // Publications d'aujourd'hui (minutes depuis minuit à Madagascar) : un créneau est « fait » si une publication est parue près de son heure.
  const { rows: duJour } = await db().query<{ page_id: string; minutes: number }>(
    `SELECT page_id, (EXTRACT(HOUR FROM published_at AT TIME ZONE $2) * 60 + EXTRACT(MINUTE FROM published_at AT TIME ZONE $2))::int AS minutes
       FROM posts WHERE page_id = ANY($1::uuid[]) AND (published_at AT TIME ZONE $2)::date = $3::date`,
    [ids, FUSEAU, aujourdHui],
  );
  // Objectifs des programmes fixés des 4 dernières semaines : les secteurs « 4 semaines » jugent comme le Débrief.
  const { rows: fixes } = await db().query<{ page_id: string; lundi: string; abonnes: string | null }>(
    `SELECT page_id, to_char(lundi, 'YYYY-MM-DD') AS lundi, contenu->>'abonnesSemaine' AS abonnes
       FROM programmes_semaine WHERE page_id = ANY($1::uuid[]) AND lundi BETWEEN $2::date - 28 AND $2::date`,
    [ids, lundi],
  );
  const objectifsFixesDe = (pageId: string) => {
    const m = new Map<string, number>();
    for (const f of fixes) {
      if (f.page_id !== pageId || f.abonnes === null || f.abonnes === '' || !Number.isFinite(Number(f.abonnes))) continue;
      m.set(f.lundi, Number(f.abonnes));
    }
    return m;
  };
  const pages = [];
  for (const page of ctx.pages) {
    const plan = ctx.plans.find((p) => p.code === page.code);
    if (!plan) continue;
    const serie = ctx.series.get(page.id) ?? [];
    const cible = page.followers_cibles === null ? null : Number(page.followers_cibles);
    const maintenant = abonnesAu(serie, aujourdHui);
    const ilYa7 = abonnesAu(serie, ajouterJours(aujourdHui, -7));
    const programme = await chargerProgramme(page.code, ctx, 'courante');
    // Demain : dans la semaine en cours, sauf le dimanche (le lundi suivant ouvre la semaine prochaine).
    const demain = ajouterJours(aujourdHui, 1);
    const programmeDemain = programme && demain <= programme.programme.dimanche ? programme : await chargerProgramme(page.code, ctx, 'prochaine');
    const levier = plan.leviers.find((l) => l.niveau !== 'succes' && l.id !== 'rythme') ?? null;
    const creneauxDu = (p: typeof programme, jour: string) => (p?.programme.creneaux ?? [])
      .filter((c) => c.jour === jour)
      .map((c) => ({ heure: c.heure, horaire: c.horaire, format: c.format, sujet: c.sujet }));
    pages.push({
      code: page.code,
      nom: page.nom,
      aPhotoProfil: page.a_photo_profil,
      actuel: plan.objectif.actuel,
      cible,
      progression: plan.objectif.progression,
      requis: plan.objectif.requis,
      observe: plan.objectif.observe,
      verdict: plan.objectif.verdict,
      gain7: maintenant !== null && ilYa7 !== null ? maintenant - ilYa7 : null,
      publications7: Number(volumes.find((v) => v.page_id === page.id)?.n ?? 0),
      semaines: historiqueSemaines(serie, cible, page.date_cible, lundi, 4, aujourdHui, objectifsFixesDe(page.id))
        .map((s) => ({ lundi: s.lundi, verdict: s.verdict, gain: s.gain, objectif: s.objectif })),
      priorite: levier?.titre ?? null,
      prioriteDetail: levier?.constat ?? null,
      aujourdhui: marquerCreneauxFaits(creneauxDu(programme, aujourdHui), duJour.filter((d) => d.page_id === page.id).map((d) => Number(d.minutes))),
      demain: creneauxDu(programmeDemain, demain),
    });
  }
  return { aujourdHui, pages };
}

const cacheMuret = creerCacheExport<Awaited<ReturnType<typeof chargerMuret>>>(5 * 60_000);
const cacheDebrief = creerCacheExport<Awaited<ReturnType<typeof chargerDebrief>>>(5 * 60_000);

export function enregistrerDebrief(app: FastifyInstance, exiger: Exiger): void {
  app.get('/api/debrief', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { semaine } = req.query as { semaine?: string };
    const lundi = typeof semaine === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(semaine) ? semaine : undefined;
    return cacheDebrief.obtenir(lundi ?? 'defaut', () => chargerDebrief(lundi));
  });

  app.get('/api/muret', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    return cacheMuret.obtenir('muret', () => chargerMuret());
  });
}
