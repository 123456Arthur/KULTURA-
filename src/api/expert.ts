// Tableau de bord expert : analyse d'une page et ajout de photo par capture d'écran.
// Lecture : tout lecteur. Ajout de photo : éditeur ou administrateur. Aucun token ni responsable n'est renvoyé.
import type { FastifyInstance } from 'fastify';
import { db } from '../lib/db';
import { analyserPage, type Publication, type PointAbonnes } from '../lib/analyse';
import { calculerTableauGlobal } from '../lib/tableau-global';
import { solutionAlerte } from '../lib/alertes';
import { construireRapport } from '../lib/rapport';
import { analyserImageIA } from '../lib/analyse-ia';
import { resumeProgrammeSemaine, rythmesDesPages } from './objectifs';

const FUSEAU = 'Indian/Antananarivo';
const MAX_CAPTURE_OCTETS = 3 * 1024 * 1024;
const REGEX_IMAGE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
const REGEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Vérifie que les octets sont bien une image du type annoncé (pas seulement l'extension ou l'en-tête texte). */
function signatureImage(buf: Buffer, mime: string): boolean {
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/webp') return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

type Exiger = (req: any, reply: any, minimum: 'lecteur' | 'editeur' | 'administrateur') => any;

/** Calcul complet de la page (panneau Expert et rapport) : objectif, formats, créneaux, top, qualité. Null si la page n’existe pas. */
export async function chargerExpertPage(code: string, jours: string | undefined) {

  const pageRes = await db().query(
    `SELECT id, nom, code, followers_cibles, to_char(date_cible, 'YYYY-MM-DD') AS date_cible
       FROM pages WHERE code = $1 AND lower(code) <> 'btc'`,
    [code],
  );
  const page = pageRes.rows[0];
  if (!page) return null;

  // Un relevé par jour : le dernier de la journée (heure de Madagascar).
  const abonnesRes = await db().query(
    `SELECT to_char(captured_at AT TIME ZONE $2, 'YYYY-MM-DD') AS jour, followers
       FROM page_follower_snapshots WHERE page_id = $1 AND followers IS NOT NULL ORDER BY captured_at`,
    [page.id, FUSEAU],
  );
  const parJour = new Map<string, number>();
  for (const r of abonnesRes.rows) parJour.set(r.jour, r.followers);
  const serie: PointAbonnes[] = [...parJour.entries()].map(([jour, abonnes]) => ({ jour, abonnes }));

  const filtre = jours && /^\d{1,4}$/.test(jours) ? Number(jours) : null;
  const pubsRes = await db().query(
    `SELECT p.id, p.format, COALESCE(p.caption, '') AS texte, p.permalink, p.published_at, CASE WHEN p.media_url LIKE 'https://%' THEN p.media_url END AS media_url,
            to_char(p.published_at AT TIME ZONE $2, 'YYYY-MM-DD') AS jour,
            EXTRACT(HOUR FROM p.published_at AT TIME ZONE $2)::int AS heure,
            EXTRACT(DOW FROM p.published_at AT TIME ZONE $2)::int AS jour_semaine,
            m.likes, m.comments, m.shares, m.impressions, m.views,
            EXISTS (SELECT 1 FROM medias md WHERE md.post_id = p.id) AS a_photo
       FROM posts p
       LEFT JOIN LATERAL (
        SELECT ms.likes, ms.comments, ms.shares, ms.impressions, ms.views
          FROM metric_snapshots ms
         WHERE ms.post_id = p.id AND ms.type_capture IN ('J+36h', 'import')
         ORDER BY (ms.type_capture = 'J+36h') DESC, ms.captured_at DESC
         LIMIT 1
      ) m ON true
      WHERE p.page_id = $1
        AND ($3::int IS NULL OR p.published_at >= now() - make_interval(days => $3::int))
      ORDER BY p.published_at`,
    [page.id, FUSEAU, filtre],
  );
  const publications: Publication[] = pubsRes.rows.map((r) => ({
    id: r.id, publieeAt: new Date(r.published_at).toISOString(), jour: r.jour, heure: r.heure,
    jourSemaine: r.jour_semaine, format: r.format, texte: r.texte, lien: r.permalink,
    reactions: r.likes, commentaires: r.comments, partages: r.shares, impressions: r.impressions,
    vues: r.views, aPhoto: r.a_photo, imageUrl: r.media_url ?? null,
  }));

  const aujourdHui = (await db().query(`SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS j`, [FUSEAU])).rows[0].j as string;
  const analyse = analyserPage({ serie, cible: page.followers_cibles, dateCible: page.date_cible, aujourdHui, publications });
  return { page: { nom: page.nom, code: page.code, cible: page.followers_cibles, dateCible: page.date_cible }, ...analyse };
}

export function enregistrerExpert(app: FastifyInstance, exiger: Exiger): void {
  app.get('/api/pages/:code/expert', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { code } = req.params as { code: string };
    const { jours } = req.query as { jours?: string };
    const expert = await chargerExpertPage(code, jours);
    if (!expert) return reply.code(404).send({ erreur: 'Page introuvable' });
    // Le programme de la semaine : le Coach et les agents reprennent ses heures et ses formats.
    const programme = await resumeProgrammeSemaine(code).catch(() => null);
    return { ...expert, programme };
  });

  // Rapport automatique d’une page. Lecture : tout lecteur. Les chiffres viennent des mêmes calculs que le tableau de bord.
  app.get('/api/pages/:code/rapport', async (req, reply) => {
    if (!exiger(req, reply, 'lecteur')) return;
    const { code } = req.params as { code: string };
    const expert = await chargerExpertPage(code, undefined);
    if (!expert) return reply.code(404).send({ erreur: 'Page introuvable' });

    const page = (await db().query(
      `SELECT id, nom, code, domaine, statut, to_char(date_cible, 'YYYY-MM-DD') AS date_cible, followers_cibles, followers_initiaux
         FROM pages WHERE code = $1 AND lower(code) <> 'btc'`,
      [code],
    )).rows[0];
    if (!page) return reply.code(404).send({ erreur: 'Page introuvable' });

    const maintenant = new Date();
    const debut = new Date(maintenant.getTime() - 30 * 86_400_000);
    const tableau = await calculerTableauGlobal(debut, maintenant, await rythmesDesPages().catch(() => new Map()));
    const ligne = tableau.pages.find((p: { code: string }) => p.code === code) as
      | { score: number | null; score_partiel: boolean; score_forts: string[]; score_faibles: string[] }
      | undefined;
    const note = ligne
      ? { score: ligne.score, partiel: ligne.score_partiel, forts: ligne.score_forts, faibles: ligne.score_faibles }
      : null;

    const repere = (await db().query(
      `SELECT max(p.published_at) AS derniere,
              count(*)::int AS publications,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM metric_snapshots s WHERE s.post_id = p.id AND s.is_final))::int AS mesurees,
              to_char(min(p.published_at) AT TIME ZONE $2, 'YYYY-MM-DD') AS premiere,
              to_char(now() AT TIME ZONE $2, 'YYYY-MM-DD') AS aujourdhui
         FROM posts p WHERE p.page_id = $1`,
      [page.id, FUSEAU],
    )).rows[0];

    const alertes = (await db().query(
      `SELECT a.type, a.message, a.created_at FROM alerts a
        WHERE a.page_id = $1 AND a.statut <> 'resolue'
        ORDER BY a.created_at DESC LIMIT 50`,
      [page.id],
    )).rows;
    const idees = (await db().query(
      `SELECT i.titre, i.statut, i.origine, i.objectif, po.permalink AS source_lien
         FROM ideas i LEFT JOIN posts po ON po.id = i.source_post_id
        WHERE i.page_id = $1 ORDER BY i.created_at DESC LIMIT 12`,
      [page.id],
    )).rows;
    const concurrents = page.domaine
      ? (await db().query(`SELECT nom, url, notes FROM competitors WHERE domaine = $1 ORDER BY nom`, [page.domaine])).rows
      : [];

    return construireRapport({
      genereLe: maintenant,
      nomPage: page.nom,
      code: page.code,
      domaine: page.domaine ?? null,
      statut: page.statut,
      analyse: expert,
      cible: page.followers_cibles,
      dateCible: page.date_cible,
      depart: page.followers_initiaux ?? null,
      programme: await resumeProgrammeSemaine(code).catch(() => null),
      note,
      periode: { debut: repere?.premiere ?? repere?.aujourdhui ?? '', fin: repere?.aujourdhui ?? '' },
      derniereLe: repere?.derniere ? new Date(repere.derniere) : null,
      publicationsMesurees: repere?.mesurees ?? 0,
      alertes: alertes.map((a: { type: string; message: string; created_at: Date }) => ({ ...a, solution: solutionAlerte(a.type) })),
      idees,
      concurrents,
    });
  });

  // Analyse IA d’une image. Éditeur uniquement, à la demande : chaque appel est payant, rien ne tourne en automatique.
  app.post('/api/posts/:id/analyse-ia', async (req, reply) => {
    const s = exiger(req, reply, 'editeur');
    if (!s) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(404).send({ erreur: 'Publication introuvable' });
    const ligne = (await db().query(
      `SELECT p.caption, p.format, pg.code AS page_code, md.mime, md.contenu
         FROM posts p
         JOIN pages pg ON pg.id = p.page_id AND lower(pg.code) <> 'btc'
         LEFT JOIN medias md ON md.post_id = p.id
        WHERE p.id = $1 LIMIT 1`,
      [id],
    )).rows[0];
    if (!ligne) return reply.code(404).send({ erreur: 'Publication introuvable' });
    if (!ligne.contenu) {
      return { statut: 'a_completer', raison: 'Aucune image enregistrée pour cette publication : ajoutez une capture.' };
    }
    const legende = String(ligne.caption ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    const contexte = `page ${ligne.page_code}, format ${ligne.format ?? 'non renseigné'}, légende : ${legende || 'aucune'}`;
    const resultat = await analyserImageIA({ octets: Buffer.from(ligne.contenu), mime: ligne.mime, contexte });
    // Journal seulement quand l’IA a répondu : un refus (clé absente, image trop lourde) n’est pas tracé.
    if (resultat.statut === 'ok') {
      await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'analyse_ia', $2)`, [s.userId, id]);
    }
    return resultat;
  });

  app.post('/api/medias/posts/:id/capture', { bodyLimit: 6 * 1024 * 1024 }, async (req, reply) => {
    const session = exiger(req, reply, 'editeur') as { userId: string } | null;
    if (!session) return;
    const { id } = req.params as { id: string };
    if (!REGEX_UUID.test(id)) return reply.code(400).send({ erreur: 'Identifiant invalide' });

    const corps = req.body as { image?: unknown } | undefined;
    const image = typeof corps?.image === 'string' ? corps.image : '';
    const m = REGEX_IMAGE.exec(image);
    if (!m) return reply.code(400).send({ erreur: 'Image invalide : JPEG, PNG ou WebP attendu' });
    const mime = m[1] ?? '';
    const contenu = Buffer.from(m[2] ?? '', 'base64');
    if (contenu.length === 0 || contenu.length > MAX_CAPTURE_OCTETS) {
      return reply.code(400).send({ erreur: 'Image trop lourde (3 Mo maximum)' });
    }
    if (!signatureImage(contenu, mime)) return reply.code(400).send({ erreur: 'Le fichier n’est pas une image valide' });

    const existe = await db().query(
      `SELECT p.id FROM posts p JOIN pages pg ON pg.id = p.page_id WHERE p.id = $1 AND lower(pg.code) <> 'btc'`,
      [id],
    );
    if (existe.rowCount === 0) return reply.code(404).send({ erreur: 'Publication introuvable' });

    await db().query(
      `INSERT INTO medias (post_id, kind, mime, contenu, origine) VALUES ($1, 'publication', $2, $3, 'capture')
       ON CONFLICT (post_id) DO UPDATE SET mime = EXCLUDED.mime, contenu = EXCLUDED.contenu, origine = 'capture', recupere_at = now()`,
      [id, mime, contenu],
    );
    await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'capture_photo', $2)`, [session.userId, id]);
    return { ok: true };
  });

  // Photo de profil ou de couverture d'une page : ajout ou remplacement par l'équipe.
  // La collecte n'écrase pas ces photos (origine = 'capture').
  app.post('/api/medias/pages/:code/:kind', { bodyLimit: 6 * 1024 * 1024 }, async (req, reply) => {
    const session = exiger(req, reply, 'editeur') as { userId: string } | null;
    if (!session) return;
    const { code, kind } = req.params as { code: string; kind: string };
    if (kind !== 'profil' && kind !== 'couverture') return reply.code(400).send({ erreur: 'Type de photo inconnu' });

    const corps = req.body as { image?: unknown } | undefined;
    const image = typeof corps?.image === 'string' ? corps.image : '';
    const m = REGEX_IMAGE.exec(image);
    if (!m) return reply.code(400).send({ erreur: 'Image invalide : JPEG, PNG ou WebP attendu' });
    const mime = m[1] ?? '';
    const contenu = Buffer.from(m[2] ?? '', 'base64');
    if (contenu.length === 0 || contenu.length > MAX_CAPTURE_OCTETS) {
      return reply.code(400).send({ erreur: 'Image trop lourde (3 Mo maximum)' });
    }
    if (!signatureImage(contenu, mime)) return reply.code(400).send({ erreur: 'Le fichier n’est pas une image valide' });

    const page = await db().query(`SELECT id FROM pages WHERE code = $1 AND lower(code) <> 'btc'`, [code]);
    if (page.rowCount === 0) return reply.code(404).send({ erreur: 'Page introuvable' });
    const pageId = page.rows[0].id as string;

    await db().query(
      `INSERT INTO medias (page_id, kind, mime, contenu, origine) VALUES ($1, $2, $3, $4, 'capture')
       ON CONFLICT (page_id, kind) DO UPDATE SET mime = EXCLUDED.mime, contenu = EXCLUDED.contenu, origine = 'capture', recupere_at = now()`,
      [pageId, kind, mime, contenu],
    );
    await db().query(`UPDATE pages SET photo_maj_at = now() WHERE id = $1`, [pageId]);
    await db().query(`INSERT INTO audit_logs (user_id, action, cible) VALUES ($1, 'photo_page', $2)`, [session.userId, `${code}:${kind}`]);
    return { ok: true };
  });
}
