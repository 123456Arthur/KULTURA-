// Cache des photos : profil et couverture des pages, images des publications.
// Les URL Facebook sont temporaires : chaque image est téléchargée puis stockée en base.
import { db } from '../lib/db';
import {
  compresserPhoto, JOURS_AVANT_ARCHIVE, LARGEUR_ARCHIVE, LARGEUR_MAX, QUALITE_ARCHIVE,
} from '../lib/compression-photo';
import { dechiffrer } from '../lib/secrets';
import { lireImagePublication, lirePhotosPage, telechargerImage } from './meta';

const AGE_PHOTO_PAGE_MS = 12 * 60 * 60 * 1000;
const LIMITE_PUBLICATIONS_PAR_PASSE = 40;
/** Au-delà de ce nombre d’échecs, une image refusée (hôte, poids, jeton) n’est plus réessayée. */
const ESSAIS_PHOTO_MAX = 5;

export interface ResultatMedias {
  pages: number;
  publications: number;
  erreurs: number;
}

/** Télécharge les photos manquantes ou trop anciennes. Une erreur sur une image n'arrête pas les autres. */
export async function cacherPhotos(): Promise<ResultatMedias> {
  const resultat: ResultatMedias = { pages: 0, publications: 0, erreurs: 0 };

  const { rows: pages } = await db().query<{ id: string; code: string; facebook_page_id: string; token_chiffre: Buffer }>(
    `SELECT id, code, facebook_page_id, token_chiffre FROM pages
      WHERE facebook_page_id IS NOT NULL
        AND token_chiffre IS NOT NULL
        AND lower(code) <> 'btc'
        AND (photo_maj_at IS NULL OR photo_maj_at < now() - ($1 || ' milliseconds')::interval)`,
    [String(AGE_PHOTO_PAGE_MS)],
  );
  for (const page of pages) {
    try {
      const photos = await lirePhotosPage(page.facebook_page_id, dechiffrer(page.token_chiffre));
      const images: [string, string | null][] = [['profil', photos.profil], ['couverture', photos.couverture]];
      for (const [kind, url] of images) {
        if (!url) continue;
        const image = await compresserPhoto(await telechargerImage(url), LARGEUR_MAX[kind as 'profil' | 'couverture']);
        await db().query(
          `INSERT INTO medias (page_id, kind, mime, contenu, compressee) VALUES ($1, $2, $3, $4, true)
           ON CONFLICT (page_id, kind) DO UPDATE SET mime = EXCLUDED.mime, contenu = EXCLUDED.contenu, recupere_at = now(), compressee = true
           WHERE medias.origine IS DISTINCT FROM 'capture'`,
          [page.id, kind, image.mime, image.contenu],
        );
      }
      await db().query(`UPDATE pages SET photo_maj_at = now() WHERE id = $1`, [page.id]);
      resultat.pages += 1;
    } catch {
      resultat.erreurs += 1; // message non journalisé : il peut contenir une URL signée
    }
  }

  const { rows: publications } = await db().query<{ id: string; post_id: string; media_url: string; token_chiffre: Buffer | null }>(
    `SELECT po.id, po.post_id, po.media_url, pg.token_chiffre
       FROM posts po JOIN pages pg ON pg.id = po.page_id
      WHERE po.media_url IS NOT NULL
        AND lower(pg.code) <> 'btc'
        AND po.photo_echecs < $2
        AND NOT EXISTS (SELECT 1 FROM medias m WHERE m.post_id = po.id)
      ORDER BY po.published_at DESC
      LIMIT $1`,
    [LIMITE_PUBLICATIONS_PAR_PASSE, ESSAIS_PHOTO_MAX],
  );
  for (const publication of publications) {
    try {
      let image: { mime: string; contenu: Buffer };
      try {
        image = await telechargerImage(publication.media_url);
      } catch {
        // Adresse Facebook expirée : Meta en fournit une neuve, tant que le jeton de la page est valide.
        if (!publication.token_chiffre) throw new Error('Pas de jeton pour renouveler l’image');
        const neuve = await lireImagePublication(publication.post_id, dechiffrer(publication.token_chiffre));
        if (!neuve) throw new Error('Meta ne fournit plus d’image');
        await db().query('UPDATE posts SET media_url = $2 WHERE id = $1', [publication.id, neuve]);
        image = await telechargerImage(neuve);
      }
      const compressee = await compresserPhoto(image, LARGEUR_MAX.publication);
      await db().query(
        `INSERT INTO medias (post_id, kind, mime, contenu, compressee) VALUES ($1, 'publication', $2, $3, true)`,
        [publication.id, compressee.mime, compressee.contenu],
      );
      resultat.publications += 1;
    } catch {
      resultat.erreurs += 1; // message non journalisé : il peut contenir une URL signée
      // Après plusieurs refus, la publication sort de la file : elle ne bloque plus les suivantes.
      await db().query('UPDATE posts SET photo_echecs = photo_echecs + 1 WHERE id = $1', [publication.id]).catch(() => undefined);
    }
  }
  return resultat;
}

export interface ResultatCompression {
  traitees: number;
  octetsGagnes: number;
}

const LOT_COMPRESSION = 20;

/**
 * Recompresse, lot par lot, les photos de Meta stockées avant la compression, jusqu'à l'échéance.
 * Chaque photo n'est traitée qu'une fois (colonne compressee), même si la compression ne la réduit pas.
 * Les captures ajoutées à la main ne sont jamais touchées.
 */
export async function recompresserPhotosStockees(echeance: number): Promise<ResultatCompression> {
  const resultat: ResultatCompression = { traitees: 0, octetsGagnes: 0 };
  let dernierId = '0';
  while (Date.now() < echeance) {
    const { rows } = await db().query<{ id: string; kind: 'publication' | 'profil' | 'couverture'; mime: string; contenu: Buffer }>(
      `SELECT id, kind, mime, contenu FROM medias
        WHERE NOT compressee AND origine = 'meta' AND id > $1
        ORDER BY id LIMIT $2`,
      [dernierId, LOT_COMPRESSION],
    );
    if (rows.length === 0) break;
    for (const ligne of rows) {
      if (Date.now() >= echeance) return resultat;
      dernierId = String(ligne.id);
      const image = await compresserPhoto({ mime: ligne.mime, contenu: ligne.contenu }, LARGEUR_MAX[ligne.kind] ?? LARGEUR_MAX.publication);
      await db().query(
        `UPDATE medias SET mime = $2, contenu = $3, compressee = true WHERE id = $1 AND origine = 'meta'`,
        [ligne.id, image.mime, image.contenu],
      );
      resultat.traitees += 1;
      resultat.octetsGagnes += ligne.contenu.length - image.contenu.length;
    }
  }
  return resultat;
}

/**
 * Archive : les photos de publication de plus de 6 mois (date de la publication) deviennent une vignette de 360 px.
 * Une seule fois par photo (colonne archivee). Les captures ajoutées à la main ne sont jamais touchées.
 */
export async function archiverAnciennesPhotos(echeance: number): Promise<ResultatCompression> {
  const resultat: ResultatCompression = { traitees: 0, octetsGagnes: 0 };
  let dernierId = '0';
  while (Date.now() < echeance) {
    const { rows } = await db().query<{ id: string; mime: string; contenu: Buffer }>(
      `SELECT m.id, m.mime, m.contenu FROM medias m JOIN posts p ON p.id = m.post_id
        WHERE NOT m.archivee AND m.kind = 'publication' AND m.origine = 'meta' AND m.id > $1
          AND p.published_at < now() - ($3 || ' days')::interval
        ORDER BY m.id LIMIT $2`,
      [dernierId, LOT_COMPRESSION, String(JOURS_AVANT_ARCHIVE)],
    );
    if (rows.length === 0) break;
    for (const ligne of rows) {
      if (Date.now() >= echeance) return resultat;
      dernierId = String(ligne.id);
      const image = await compresserPhoto({ mime: ligne.mime, contenu: ligne.contenu }, LARGEUR_ARCHIVE, QUALITE_ARCHIVE);
      await db().query(
        `UPDATE medias SET mime = $2, contenu = $3, compressee = true, archivee = true WHERE id = $1 AND origine = 'meta'`,
        [ligne.id, image.mime, image.contenu],
      );
      resultat.traitees += 1;
      resultat.octetsGagnes += ligne.contenu.length - image.contenu.length;
    }
  }
  return resultat;
}
