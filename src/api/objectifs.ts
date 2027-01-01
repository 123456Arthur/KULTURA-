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
import { construireProgramme } from '../lib/programme-semaine';
import type { CapExport, ProgrammeExport } from '../lib/export-donnees';

const FUSEAU = 'Indian/Antananarivo';

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;

export async function chargerPlans() {
  const aujourdHui = (await db().query<{ j: string }>(`SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS j`, [FUSEAU])).rows[0]?.j as string;
  const { rows: pages } = await db().query<{ id: string; code: string; nom: string; followers_cibles: number | null; date_cible: string | null }>(
    `SELECT id, code, nom, followers_cibles, to_char(date_cible, 'YYYY-MM-DD') AS date_cible
       FROM pages WHERE lower(code) <> 'btc' AND lower(nom) NOT LIKE 'btc%' ORDER BY nom`,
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
  return { aujourdHui, plans };
}

/** Mesure retenue d'une publication : la capture à 36 h, sinon l'import. */
const MESURE = `JOIN LATERAL (
    SELECT ms.likes, ms.comments, ms.shares FROM metric_snapshots ms
     WHERE ms.post_id = p.id AND ms.type_capture IN ('J+36h', 'import') AND ms.likes IS NOT NULL AND ms.comments IS NOT NULL
     ORDER BY (ms.type_capture = 'J+36h') DESC, ms.captured_at DESC LIMIT 1
  ) m ON true`;

/** Programme de la semaine d'une page, calculé sur ses propres résultats. Null si la page n'existe pas (ou BTC). */
export async function chargerProgramme(code: string, precharge?: Awaited<ReturnType<typeof chargerPlans>>) {
  if (code.trim().toLowerCase() === 'btc') return null;
  const { aujourdHui, plans } = precharge ?? await chargerPlans();
  const plan = plans.find((p) => p.code === code);
  if (!plan) return null;
  const page = (await db().query<{ id: string }>(`SELECT id FROM pages WHERE code = $1`, [code])).rows[0];
  if (!page) return null;

  const { rows: tranches } = await db().query<{ debut: number; n: number; mediane: number | null }>(
    `SELECT (EXTRACT(HOUR FROM p.published_at AT TIME ZONE $2)::int / 3 * 3) AS debut, count(*)::int AS n,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY m.likes + m.comments) AS mediane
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
      ORDER BY score DESC, p.published_at DESC LIMIT 12`,
    [page.id],
  );

  const programme = construireProgramme({
    nom: plan.nom,
    aujourdHui,
    surLeCap: ['en_avance', 'dans_le_rythme', 'atteint'].includes(plan.objectif.verdict),
    actualite: plan.actualite,
    tresAmbitieux: plan.objectif.ambition === 'tres_ambitieux',
    actuel: plan.objectif.actuel,
    gainMensuelRequis: plan.objectif.gainMensuelRequis,
    parSemaineActuel: plan.publication.parSemaine,
    cadence: plan.cadenceConseillee,
    partenaire: plan.partenaire,
    tranches: tranches.map((t) => ({ debut: Number(t.debut), n: Number(t.n), mediane: t.mediane === null ? null : Number(t.mediane) })),
    formats: formats.map((f) => ({ format: f.format, n: Number(f.n), mediane: f.mediane === null ? null : Number(f.mediane) })),
    fortes: fortes.flatMap((f) => {
      const accroche = premiereLigne(f.caption);
      return accroche ? [{
        id: String(f.id), accroche, format: f.format, score: Number(f.score),
        partages: f.shares === null ? null : Number(f.shares), lien: f.permalink, publieeAt: new Date(f.published_at).toISOString(),
      }] : [];
    }),
  });
  return { page: { code: plan.code, nom: plan.nom }, verdict: plan.objectif.verdict, programme };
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
      const r = await chargerProgramme(p.code, precharge);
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
    const resultat = await chargerProgramme(code);
    if (!resultat) return reply.code(404).send({ erreur: 'Page introuvable' });
    return resultat;
  });
}
