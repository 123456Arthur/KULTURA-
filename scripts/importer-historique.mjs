// Importe l'historique d'une page à partir des exports des connecteurs. Idempotent : relancer ne duplique rien.
// Usage : node scripts/importer-historique.mjs --page natiora-kely --windsor FICHIER --supermetrics FICHIER --abonnes FICHIER
// Les données importées portent type_capture = 'import' : elles ne sont jamais présentées comme une capture à 36 h.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import pg from 'pg';

const { values: a } = parseArgs({
  options: {
    page: { type: 'string' }, windsor: { type: 'string' },
    supermetrics: { type: 'string' }, abonnes: { type: 'string' },
  },
});
if (!a.page) throw new Error('Paramètre --page requis (code de la page)');

const FORMATS = { album: 'carrousel', photo: 'photo', video_inline: 'vidéo', video: 'vidéo', share: 'lien', link: 'lien' };
const formatDe = (t) => FORMATS[(t ?? '').toLowerCase()] ?? null; // null = À compléter
const nombre = (v) => (v === null || v === undefined || v === '' || v === 'null' ? null : Number(v));
const heureUtc = (s) => new Date(s.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? '' : 'Z')).toISOString();
const heureWindsor = (s) => new Date(s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')).toISOString();

function lignesWindsor(fichier) {
  return JSON.parse(readFileSync(fichier, 'utf8')).data.map((r) => {
    const video = formatDe(r.type) === 'vidéo';
    const vues = video && nombre(r.post_video_views) > 0 ? nombre(r.post_video_views) : null;
    return {
      post_id: r.post_id, publie: heureWindsor(r.post_created_time), lien: r.permalink_url,
      type: r.type, texte: r.post_message ?? '', image: r.full_picture || null,
      j: nombre(r.post_reactions_total), c: nombre(r.post_comments_total),
      p: nombre(r.post_activity_by_action_type_share), vues, impressions: nombre(r.post_impressions),
    };
  });
}

function lignesSupermetrics(fichier) {
  return JSON.parse(readFileSync(fichier, 'utf8')).map((r) => ({
    post_id: r.post_id, publie: heureUtc(r.created), lien: r.permalink,
    type: r.type, texte: (r.message ?? '').replace(/\\n/g, '\n').replace(/\\"/g, '"').trim(),
    image: r.picture || null, j: nombre(r.reactions), c: nombre(r.comments), p: nombre(r.shares),
    vues: null, impressions: null,
  }));
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'false' ? false : undefined });
await client.connect();
try {
  await client.query('BEGIN');
  const { rows: pages } = await client.query('SELECT id FROM pages WHERE code = $1', [a.page]);
  if (pages.length !== 1) throw new Error(`Page inconnue : ${a.page}`);
  const pageId = pages[0].id;

  // Priorité aux données Windsor (plus complètes) ; Supermetrics complète la période antérieure.
  // Pour les partages, une valeur absente chez Windsor est reprise de Supermetrics.
  const parPost = new Map();
  if (a.supermetrics) for (const l of lignesSupermetrics(a.supermetrics)) parPost.set(l.post_id, l);
  if (a.windsor) {
    for (const l of lignesWindsor(a.windsor)) parPost.set(l.post_id, { ...l, p: l.p ?? parPost.get(l.post_id)?.p ?? null });
  }

  let publications = 0;
  for (const l of parPost.values()) {
    const { rows } = await client.query(
      `INSERT INTO posts (post_id, page_id, published_at, permalink, caption, media_url, format, capture_due_at, capture_status, captured_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $3::timestamptz + interval '36 hours', 'importee', now())
       ON CONFLICT (post_id) DO UPDATE SET permalink = EXCLUDED.permalink, caption = EXCLUDED.caption,
         media_url = COALESCE(EXCLUDED.media_url, posts.media_url), format = EXCLUDED.format
       RETURNING id`,
      [l.post_id, pageId, l.publie, l.lien, l.texte || null, l.image, formatDe(l.type)],
    );
    // Meta omet le champ des partages quand il n'y en a aucun : une valeur absente vaut 0 (voir src/lib/compteurs.ts).
    const partages = l.p ?? 0;
    const indispo = ['reach', 'engagement_rate'];
    if (l.vues === null) indispo.unshift('views');
    if (l.impressions === null) indispo.push('impressions');
    await client.query(
      `INSERT INTO metric_snapshots (post_id, type_capture, likes, comments, shares, views, reach, impressions, engagement_rate, denominateur_type, donnees_indisponibles, is_final, captured_at)
       VALUES ($1, 'import', $2, $3, $4, $5, NULL, $6, NULL, NULL, $7, true, now())
       ON CONFLICT (post_id, type_capture) DO UPDATE SET likes = EXCLUDED.likes, comments = EXCLUDED.comments,
         shares = EXCLUDED.shares, views = EXCLUDED.views, impressions = EXCLUDED.impressions,
         donnees_indisponibles = EXCLUDED.donnees_indisponibles, captured_at = now()`,
      [rows[0].id, l.j, l.c, partages, l.vues, l.impressions, indispo],
    );
    publications += 1;
  }

  let abonnes = 0;
  if (a.abonnes) {
    for (const j of JSON.parse(readFileSync(a.abonnes, 'utf8'))) {
      const r = await client.query(
        `INSERT INTO page_follower_snapshots (page_id, followers, captured_at)
         SELECT $1, $2, ($3::date + time '12:00') AT TIME ZONE 'UTC'
         WHERE NOT EXISTS (SELECT 1 FROM page_follower_snapshots WHERE page_id = $1 AND captured_at = ($3::date + time '12:00') AT TIME ZONE 'UTC')`,
        [pageId, j.abonnes, j.jour],
      );
      abonnes += r.rowCount ?? 0;
    }
  }
  await client.query('COMMIT');
  console.log(`importé : ${publications} publications (dédoublonnées), ${abonnes} relevés d'abonnés`);
} catch (err) {
  await client.query('ROLLBACK');
  throw err;
} finally {
  await client.end();
}
