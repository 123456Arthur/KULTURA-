// Atelier de contenu : repères de ce qui a fait réagir une page, et rédaction assistée (optionnelle, avec la clé IA).
// Lecture : tout lecteur. Rédaction : éditeur ou administrateur, 20 demandes par heure et par compte.
import type { FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import { construireAtelier, type PublicationAtelier } from '../lib/atelier';
import { rediger } from '../lib/redaction-ia';

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;

const FORMATS_REDACTION = ['photo', 'vidéo', 'carrousel', 'texte', 'lien'];
const MAX_REDACTIONS_PAR_HEURE = 20;
const UNE_HEURE_MS = 3_600_000;
const demandes = new Map<string, number[]>();

/** Limite par compte : la clé IA se paie à l’usage, un clic répété ne doit pas la vider. */
export function autoriserRedaction(userId: string, maintenant = Date.now()): boolean {
  const recentes = (demandes.get(userId) ?? []).filter((t) => maintenant - t < UNE_HEURE_MS);
  if (recentes.length >= MAX_REDACTIONS_PAR_HEURE) {
    demandes.set(userId, recentes);
    return false;
  }
  recentes.push(maintenant);
  demandes.set(userId, recentes);
  return true;
}

const nombreOuNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Toutes les publications d’une page, avec leur texte et leurs mesures quand elles existent. Une seule mesure par publication. */
export async function chargerAtelier(
  code: string,
): Promise<{ page: string; donnees: ReturnType<typeof construireAtelier> } | null> {
  // La page BTC est exclue de toutes les vues du site : même règle ici.
  if (code.trim().toLowerCase() === 'btc') return null;
  const page = (await db().query<{ nom: string }>(`SELECT nom FROM pages WHERE code = $1 AND lower(code) <> 'btc' AND lower(nom) NOT LIKE 'btc%'`, [code])).rows[0];
  if (!page) return null;
  const { rows } = await db().query(
    `SELECT p.id, p.published_at, p.format, p.caption AS texte, p.permalink AS lien,
            m.likes AS reactions, m.comments AS commentaires, m.shares AS partages, m.views AS vues,
            EXISTS (SELECT 1 FROM medias md WHERE md.post_id = p.id) AS a_photo
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id AND pg.code = $1
       LEFT JOIN LATERAL (
         SELECT ms.likes, ms.comments, ms.shares, ms.views
           FROM metric_snapshots ms
          WHERE ms.post_id = p.id AND ms.type_capture IN ('J+36h', 'import')
          ORDER BY (ms.type_capture = 'J+36h') DESC, ms.captured_at DESC
          LIMIT 1
       ) m ON true
      ORDER BY p.published_at DESC
      LIMIT 2000`,
    [code],
  );
  const publications: PublicationAtelier[] = rows.map((r) => ({
    id: String(r.id),
    publieeAt: new Date(r.published_at).toISOString(),
    format: r.format ?? null,
    texte: r.texte ?? null,
    lien: r.lien ?? null,
    reactions: nombreOuNull(r.reactions),
    commentaires: nombreOuNull(r.commentaires),
    partages: nombreOuNull(r.partages),
    vues: nombreOuNull(r.vues),
    aPhoto: Boolean(r.a_photo),
  }));
  return { page: page.nom, donnees: construireAtelier(publications) };
}

export function enregistrerAtelier(app: FastifyInstance, exiger: Exiger): void {
  app.get('/api/pages/:code/atelier', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { code } = req.params as { code: string };
    const atelier = await chargerAtelier(code);
    if (!atelier) return reply.code(404).send({ erreur: 'Page introuvable' });
    return atelier;
  });

  app.post('/api/pages/:code/redaction', async (req, reply) => {
    const session = exiger(req, reply, 'editeur');
    if (!session) return;
    const { code } = req.params as { code: string };
    const corps = (req.body ?? {}) as { sujet?: unknown; format?: unknown };
    const sujet = typeof corps.sujet === 'string' ? corps.sujet.replace(/\s+/g, ' ').trim() : '';
    const longueur = Array.from(sujet).length;
    if (longueur < 5 || longueur > 300) {
      return reply.code(400).send({ erreur: 'Sujet : entre 5 et 300 caractères.' });
    }
    const format = typeof corps.format === 'string' && FORMATS_REDACTION.includes(corps.format) ? corps.format : 'photo';
    // La page est vérifiée avant de compter la demande : une adresse inconnue ne consomme pas de rédaction.
    const atelier = await chargerAtelier(code);
    if (!atelier) return reply.code(404).send({ erreur: 'Page introuvable' });
    if (!autoriserRedaction(session.userId)) {
      return reply.code(429).send({ erreur: 'Limite atteinte : 20 rédactions par heure. Réessayez un peu plus tard.' });
    }
    const exemples = atelier.donnees.accroches.meilleures.map((m) => ({
      accroche: m.accroche,
      reactions: m.reactions,
      commentaires: m.commentaires,
    }));
    const resultat = await rediger({ pageNom: atelier.page, sujet, format, exemples });
    if (resultat.statut === 'ok') {
      await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'redaction_ia', $2)`, [session.userId, code]);
    }
    return resultat;
  });
}
