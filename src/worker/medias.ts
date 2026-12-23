// Cache des photos : profil et couverture des pages, images des publications.
// Les URL Facebook sont temporaires : chaque image est téléchargée puis stockée en base.
import { db } from '../lib/db';
import { dechiffrer } from '../lib/secrets';
import { lirePhotosPage, telechargerImage } from './meta';

const AGE_PHOTO_PAGE_MS = 12 * 60 * 60 * 1000;
const LIMITE_PUBLICATIONS_PAR_PASSE = 40;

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
        const image = await telechargerImage(url);
        await db().query(
          `INSERT INTO medias (page_id, kind, mime, contenu) VALUES ($1, $2, $3, $4)
           ON CONFLICT (page_id, kind) DO UPDATE SET mime = EXCLUDED.mime, contenu = EXCLUDED.contenu, recupere_at = now()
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

  const { rows: publications } = await db().query<{ id: string; media_url: string }>(
    `SELECT po.id, po.media_url
       FROM posts po JOIN pages pg ON pg.id = po.page_id
      WHERE po.media_url IS NOT NULL
        AND lower(pg.code) <> 'btc'
        AND po.published_at > now() - interval '60 days'
        AND NOT EXISTS (SELECT 1 FROM medias m WHERE m.post_id = po.id)
      ORDER BY po.published_at DESC
      LIMIT $1`,
    [LIMITE_PUBLICATIONS_PAR_PASSE],
  );
  for (const publication of publications) {
    try {
      const image = await telechargerImage(publication.media_url);
      await db().query(
        `INSERT INTO medias (post_id, kind, mime, contenu) VALUES ($1, 'publication', $2, $3)`,
        [publication.id, image.mime, image.contenu],
      );
      resultat.publications += 1;
    } catch {
      resultat.erreurs += 1;
    }
  }
  return resultat;
}
