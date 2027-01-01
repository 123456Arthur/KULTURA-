// Cap 2027 : plan de croissance des 7 pages vers leur objectif d'abonnés.
// Lecture : tout lecteur. BTC est exclue. Aucun token ni responsable n'est renvoyé.
import type { FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import type { PointAbonnes } from '../lib/analyse';
import {
  analyserPublication, calculerObjectifPlan, cadenceConseillee, leviersDeCroissance, partenaireCollaboration,
  partVideoConseillee, trajectoire, PAGES_ACTUALITES, type PublicationPlan,
} from '../lib/plan-croissance';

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
    return {
      code: page.code,
      nom: page.nom,
      actualite: PAGES_ACTUALITES.has(page.code),
      objectif,
      publication: pub,
      cadenceConseillee: cadenceConseillee(page.code, objectif.actuel),
      partVideoConseillee: partVideoConseillee(objectif.ambition),
      leviers: leviersDeCroissance({
        code: page.code, nom: page.nom, objectif, pub,
        pagePourCollaborer: enRetard ? partenaireCollaboration(page.code, tailles) : null,
      }),
      trajectoire: trajectoire(series.get(page.id) ?? [], objectif, aujourdHui),
    };
  });
  return { aujourdHui, plans };
}

export function enregistrerObjectifs(app: FastifyInstance, exiger: Exiger): void {
  app.get('/api/objectifs', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    return chargerPlans();
  });
}
