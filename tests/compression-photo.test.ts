// Compression des photos avant stockage, et alerte de remplissage de la base.
// La partie « base » tourne seulement sur une base locale : elle crée sa page et ses photos de test, puis les supprime.
import { afterAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { compresserPhoto, LARGEUR_ARCHIVE, LARGEUR_MAX } from '../src/lib/compression-photo';
import { etatStockage, limiteBaseMo, SEUIL_BASE_PLEINE } from '../src/lib/alertes';
import { db, fermer } from '../src/lib/db';
import { archiverAnciennesPhotos, recompresserPhotosStockees } from '../src/worker/medias';

const BASE_LOCALE = Boolean(process.env.DATABASE_URL)
  && ['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL as string).hostname);

/** Une photo réaliste : dégradé et formes, 1600 × 1200, en JPEG de bonne qualité. */
async function grandeJpeg(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f5c46"/><stop offset="1" stop-color="#e0a83f"/></linearGradient></defs>
    <rect width="1600" height="1200" fill="url(#g)"/>
    ${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 97) % 1600}" cy="${(i * 53) % 1200}" r="${20 + (i % 7) * 9}" fill="#c2553a" opacity="0.6"/>`).join('')}
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 95 }).toBuffer();
}

describe('compression des photos', () => {
  it('réduit une grande photo en WebP, à la largeur maximale, et la rend plus légère', async () => {
    const originale = await grandeJpeg();
    const r = await compresserPhoto({ mime: 'image/jpeg', contenu: originale }, LARGEUR_MAX.publication);
    expect(r.mime).toBe('image/webp');
    expect(r.contenu.length).toBeLessThan(originale.length);
    const meta = await sharp(r.contenu).metadata();
    expect(meta.width).toBe(LARGEUR_MAX.publication);
  });

  it('garde un GIF tel quel (animation) et une image illisible telle quelle', async () => {
    const gif = { mime: 'image/gif', contenu: Buffer.from('GIF89a') };
    expect(await compresserPhoto(gif, 720)).toBe(gif);
    const illisible = { mime: 'image/jpeg', contenu: Buffer.from('pas une image') };
    expect(await compresserPhoto(illisible, 720)).toBe(illisible);
  });

  it('n’agrandit jamais une petite image', async () => {
    const petite = await sharp({ create: { width: 200, height: 150, channels: 3, background: '#1f5c46' } }).png().toBuffer();
    const r = await compresserPhoto({ mime: 'image/png', contenu: petite }, 720);
    expect((await sharp(r.contenu).metadata()).width).toBe(200);
  });
});

describe('alerte de remplissage de la base', () => {
  it('s’ouvre à 80 % de la limite et donne les chiffres', () => {
    const limite = 1024;
    const sous = etatStockage(Math.floor(limite * (SEUIL_BASE_PLEINE - 0.01)) * 1024 * 1024, limite);
    expect(sous.active).toBe(false);
    const au = etatStockage(Math.ceil(limite * SEUIL_BASE_PLEINE) * 1024 * 1024, limite);
    expect(au.active).toBe(true);
    expect(au.message).toContain('sur 1024 Mo');
  });

  it('reste fermée quand la taille est inconnue, et lit la limite réglée', () => {
    expect(etatStockage(null, 1024).active).toBe(false);
    expect(limiteBaseMo({ BASE_LIMITE_MO: '512' })).toBe(512);
    expect(limiteBaseMo({})).toBe(1024);
    expect(limiteBaseMo({ BASE_LIMITE_MO: 'abc' })).toBe(1024);
  });
});

describe.skipIf(!BASE_LOCALE)('recompression des photos déjà stockées', () => {
  const suffixe = randomBytes(4).toString('hex');
  let pageId = '';

  afterAll(async () => {
    if (pageId) {
      await db().query(`DELETE FROM medias WHERE post_id IN (SELECT id FROM posts WHERE page_id = $1)`, [pageId]);
      await db().query(`DELETE FROM posts WHERE page_id = $1`, [pageId]);
      await db().query(`DELETE FROM pages WHERE id = $1`, [pageId]);
    }
    await fermer();
  });

  it('recompresse les photos de Meta une seule fois et ne touche jamais aux captures', async () => {
    const { rows: [page] } = await db().query<{ id: string }>(
      `INSERT INTO pages (code, nom, followers_cibles, statut) VALUES ($1, $2, 1000, 'actif') RETURNING id`,
      [`essai-compression-${suffixe}`, `Essai compression ${suffixe}`],
    );
    pageId = page?.id ?? '';
    const posts: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const { rows: [post] } = await db().query<{ id: string }>(
        `INSERT INTO posts (post_id, page_id, published_at, capture_due_at) VALUES ($1, $2, now(), now() + interval '36 hours') RETURNING id`,
        [`essai_${suffixe}_${i}`, pageId],
      );
      posts.push(post?.id ?? '');
    }
    const jpeg = await grandeJpeg();
    await db().query(`INSERT INTO medias (post_id, kind, mime, contenu, origine) VALUES ($1, 'publication', 'image/jpeg', $2, 'meta')`, [posts[0], jpeg]);
    await db().query(`INSERT INTO medias (post_id, kind, mime, contenu, origine) VALUES ($1, 'publication', 'image/jpeg', $2, 'capture')`, [posts[1], jpeg]);

    const bilan = await recompresserPhotosStockees(Date.now() + 30_000);
    expect(bilan.traitees).toBeGreaterThanOrEqual(1);

    const { rows } = await db().query<{ post_id: string; mime: string; taille: number; compressee: boolean }>(
      `SELECT post_id, mime, octet_length(contenu) AS taille, compressee FROM medias WHERE post_id = ANY($1::uuid[])`,
      [posts],
    );
    const meta = rows.find((r) => r.post_id === posts[0]);
    const capture = rows.find((r) => r.post_id === posts[1]);
    expect(meta?.mime).toBe('image/webp');
    expect(meta?.compressee).toBe(true);
    expect(Number(meta?.taille)).toBeLessThan(jpeg.length);
    expect(capture?.mime).toBe('image/jpeg');
    expect(Number(capture?.taille)).toBe(jpeg.length);

    // Une seconde passe ne retraite rien de ce qui l’a déjà été.
    const encore = await recompresserPhotosStockees(Date.now() + 30_000);
    const { rows: apres } = await db().query<{ taille: number }>(`SELECT octet_length(contenu) AS taille FROM medias WHERE post_id = $1`, [posts[0]]);
    expect(Number(apres[0]?.taille)).toBe(Number(meta?.taille));
    expect(encore.traitees).toBe(0);
  });

  it('ramène en vignette de 360 px les photos de plus de 6 mois, pas les récentes', async () => {
    const jpeg = await grandeJpeg();
    const ids: string[] = [];
    for (const [i, age] of [['ancienne', '200 days'], ['recente', '10 days']] as const) {
      const { rows: [post] } = await db().query<{ id: string }>(
        `INSERT INTO posts (post_id, page_id, published_at, capture_due_at)
         VALUES ($1, $2, now() - $3::interval, now()) RETURNING id`,
        [`essai_${suffixe}_${i}`, pageId, age],
      );
      ids.push(post?.id ?? '');
      await db().query(`INSERT INTO medias (post_id, kind, mime, contenu, origine) VALUES ($1, 'publication', 'image/jpeg', $2, 'meta')`, [post?.id, jpeg]);
    }
    await archiverAnciennesPhotos(Date.now() + 30_000);
    const { rows } = await db().query<{ post_id: string; contenu: Buffer; archivee: boolean }>(
      `SELECT post_id, contenu, archivee FROM medias WHERE post_id = ANY($1::uuid[])`, [ids],
    );
    const ancienne = rows.find((r) => r.post_id === ids[0]);
    const recente = rows.find((r) => r.post_id === ids[1]);
    expect(ancienne?.archivee).toBe(true);
    expect((await sharp(ancienne?.contenu as Buffer).metadata()).width).toBe(LARGEUR_ARCHIVE);
    expect(recente?.archivee).toBe(false);
  });
});
