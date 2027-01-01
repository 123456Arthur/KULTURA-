// Veille concurrentielle : concurrents par domaine et publications saisies à la main, avec leur analyse.
// Lecture : tout lecteur. Ajout, modification, suppression : éditeur ou administrateur.
import type { FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import { construireReference, analyserPublication, type LignePourReference } from '../lib/pourquoi-percee';
import { analyserConcurrent } from '../lib/veille-analyse';
import { tauxConcurrent, validerConcurrent, validerPublicationConcurrente } from '../lib/veille';
import { chargerAtelier } from './atelier';

const nombreOuNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;
const REGEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function domainesDesPages(): Promise<string[]> {
  const { rows } = await db().query<{ domaine: string }>(
    `SELECT DISTINCT domaine FROM pages WHERE lower(code) <> 'btc' AND domaine IS NOT NULL ORDER BY domaine`,
  );
  return rows.map((r) => r.domaine);
}

export function enregistrerVeille(app: FastifyInstance, exiger: Exiger): void {
  app.get('/api/competitors', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { rows } = await db().query(
      `SELECT c.id, c.nom, c.url, c.domaine, c.followers, c.notes, c.derniere_maj,
              (SELECT count(*)::int FROM competitor_posts cp WHERE cp.competitor_id = c.id) AS publications
         FROM competitors c
        ORDER BY c.domaine, c.nom`,
    );
    const groupes: Record<string, unknown[]> = {};
    for (const r of rows) (groupes[r.domaine] ??= []).push(r);
    return groupes;
  });

  app.post('/api/competitors', async (req, reply) => {
    const s = exiger(req, reply, 'editeur');
    if (!s) return;
    const v = validerConcurrent((req.body ?? {}) as Record<string, unknown>, await domainesDesPages());
    if (!v.ok) return reply.code(400).send({ erreur: v.erreur });
    try {
      const { rows } = await db().query<{ id: string }>(
        `INSERT INTO competitors (nom, url, domaine, followers, notes, derniere_maj)
         VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
        [v.valeur.nom, v.valeur.url, v.valeur.domaine, v.valeur.followers, v.valeur.notes],
      );
      await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'concurrent_ajoute', $2)`, [s.userId, rows[0]?.id ?? null]);
      return reply.code(201).send({ id: rows[0]?.id });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return reply.code(409).send({ erreur: 'Ce concurrent existe déjà dans ce domaine.' });
      throw err;
    }
  });

  app.put('/api/competitors/:id', async (req, reply) => {
    const s = exiger(req, reply, 'editeur');
    if (!s) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    const v = validerConcurrent((req.body ?? {}) as Record<string, unknown>, await domainesDesPages());
    if (!v.ok) return reply.code(400).send({ erreur: v.erreur });
    try {
      const { rowCount } = await db().query(
        `UPDATE competitors SET nom = $2, url = $3, domaine = $4, followers = $5, notes = $6, derniere_maj = now() WHERE id = $1`,
        [id, v.valeur.nom, v.valeur.url, v.valeur.domaine, v.valeur.followers, v.valeur.notes],
      );
      if (!rowCount) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
      return { ok: true };
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return reply.code(409).send({ erreur: 'Ce concurrent existe déjà dans ce domaine.' });
      throw err;
    }
  });

  app.delete('/api/competitors/:id', async (req, reply) => {
    const s = exiger(req, reply, 'editeur');
    if (!s) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    const { rowCount } = await db().query(`DELETE FROM competitors WHERE id = $1`, [id]);
    if (!rowCount) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'concurrent_supprime', $2)`, [s.userId, id]);
    return { ok: true };
  });

  app.get('/api/competitors/:id/publications', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    const { rows } = await db().query(
      `SELECT cp.id, cp.url, cp.publie_le, cp.format, cp.accroche, cp.likes, cp.comments, cp.shares,
              cp.abonnes_au_moment, cp.notes, c.followers
         FROM competitor_posts cp JOIN competitors c ON c.id = cp.competitor_id
        WHERE cp.competitor_id = $1
        ORDER BY cp.publie_le DESC NULLS LAST`,
      [id],
    );
    return rows.map((r) => ({
      ...r,
      taux: tauxConcurrent({
        likes: r.likes,
        comments: r.comments,
        shares: r.shares,
        abonnes: r.abonnes_au_moment,
      }),
    }));
  });

  app.post('/api/competitors/:id/publications', async (req, reply) => {
    const s = exiger(req, reply, 'editeur');
    if (!s) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    const v = validerPublicationConcurrente((req.body ?? {}) as Record<string, unknown>);
    if (!v.ok) return reply.code(400).send({ erreur: v.erreur });
    const { rows } = await db().query<{ id: string }>(
      `INSERT INTO competitor_posts (competitor_id, url, publie_le, format, accroche, likes, comments, shares, abonnes_au_moment, notes)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10 WHERE EXISTS (SELECT 1 FROM competitors WHERE id = $1)
       RETURNING id`,
      [id, v.valeur.url, v.valeur.publieLe, v.valeur.format, v.valeur.accroche, v.valeur.likes, v.valeur.comments,
       v.valeur.shares, v.valeur.abonnesAuMoment, v.valeur.notes],
    );
    if (rows.length === 0) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    return reply.code(201).send({ id: rows[0]?.id });
  });

  app.delete('/api/competitor-publications/:id', async (req, reply) => {
    const s = exiger(req, reply, 'editeur');
    if (!s) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Publication introuvable' });
    const { rowCount } = await db().query(`DELETE FROM competitor_posts WHERE id = $1`, [id]);
    if (!rowCount) return reply.code(404).send({ erreur: 'Publication introuvable' });
    return { ok: true };
  });

  // Analyse d’un concurrent : chiffres saisis, meilleure publication et pistes à copier ou à améliorer.
  // Les pistes viennent de notre page du même domaine ; sans comparaison fiable, elles restent « À compléter ».
  app.get('/api/competitors/:id/analyse', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    const concurrent = (await db().query(`SELECT id, nom, domaine, followers FROM competitors WHERE id = $1`, [id])).rows[0];
    if (!concurrent) return reply.code(404).send({ erreur: 'Concurrent introuvable' });
    const { rows } = await db().query(
      `SELECT id, publie_le, format, accroche, url, likes, comments, shares, abonnes_au_moment
         FROM competitor_posts
        WHERE competitor_id = $1 AND publie_le IS NOT NULL
        ORDER BY publie_le DESC
        LIMIT 500`,
      [id],
    );
    const pageDuDomaine = (await db().query<{ code: string }>(
      `SELECT code FROM pages WHERE domaine = $1 AND lower(code) <> 'btc' AND lower(nom) NOT LIKE 'btc%' ORDER BY code LIMIT 1`,
      [concurrent.domaine],
    )).rows[0];
    const atelier = pageDuDomaine ? await chargerAtelier(pageDuDomaine.code) : null;
    const abonnesActuels = nombreOuNull(concurrent.followers);
    const analyse = analyserConcurrent({
      concurrent: { nom: String(concurrent.nom), abonnesActuels },
      publications: rows.map((r) => ({
        id: String(r.id),
        publieeAt: new Date(r.publie_le).toISOString(),
        format: r.format ?? null,
        accroche: r.accroche ?? null,
        lien: r.url ?? null,
        likes: nombreOuNull(r.likes),
        comments: nombreOuNull(r.comments),
        shares: nombreOuNull(r.shares),
        abonnesAuMoment: nombreOuNull(r.abonnes_au_moment),
      })),
      page: atelier ? { nom: atelier.page, donnees: atelier.donnees } : null,
    });
    return {
      concurrent: { nom: String(concurrent.nom), domaine: String(concurrent.domaine), abonnesActuels },
      analyse,
    };
  });

  // Pourquoi cette publication concurrente a percé : même grille que pour nos publications, comparée aux autres
  // publications saisies de ce concurrent. Sans abonnés connus, le taux est « À compléter » et aucun verdict n’est donné.
  app.get('/api/competitor-publications/:id/analyse', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Publication introuvable' });
    const cible = (await db().query(
      `SELECT cp.id, cp.competitor_id, cp.url, cp.publie_le, cp.format, cp.accroche, cp.likes, cp.comments, cp.shares,
              cp.abonnes_au_moment, c.followers, c.nom
         FROM competitor_posts cp JOIN competitors c ON c.id = cp.competitor_id
        WHERE cp.id = $1`,
      [id],
    )).rows[0];
    if (!cible) return reply.code(404).send({ erreur: 'Publication introuvable' });

    // Sans abonnés du moment, le taux reste absent : on ne calcule jamais avec les abonnés actuels.
    const abonnes = cible.abonnes_au_moment as number | null;
    const taux = tauxConcurrent({ likes: cible.likes, comments: cible.comments, shares: cible.shares, abonnes });
    const { rows: autres } = await db().query(
      `SELECT cp.publie_le, cp.format, cp.likes, cp.comments, cp.shares, cp.abonnes_au_moment, c.followers
         FROM competitor_posts cp JOIN competitors c ON c.id = cp.competitor_id
        WHERE cp.competitor_id = $1 AND cp.id <> $2 AND cp.publie_le IS NOT NULL`,
      [cible.competitor_id, id],
    );
    const references: LignePourReference[] = [];
    for (const r of autres) {
      const t = tauxConcurrent({ likes: r.likes, comments: r.comments, shares: r.shares, abonnes: r.abonnes_au_moment });
      if (t !== null) references.push({ publieLe: new Date(r.publie_le), format: r.format, taux: t });
    }

    const analyse = analyserPublication(
      {
        format: cible.format,
        legende: cible.accroche,
        publieLe: new Date(cible.publie_le),
        likes: cible.likes,
        comments: cible.comments,
        shares: cible.shares,
        taux,
      },
      construireReference(references),
      null,
      { avecImage: false },
    );
    return {
      publication: { id: cible.id, concurrent: cible.nom, url: cible.url, publie_le: cible.publie_le, taux },
      analyse,
      reference: { nombre: references.length },
    };
  });
}
