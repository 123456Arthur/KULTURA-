// Compression des photos venues de Facebook avant stockage : la base gratuite (Neon) est limitée à 1 Go.
// Seules les photos de Meta sont réduites. Les captures ajoutées à la main restent intactes : elles servent
// aux conseils de qualité photo (définition, netteté).
// Deux niveaux : les photos récentes en 600 px, puis, après 6 mois, une vignette de 360 px (archive).
// Environ 2 000 photos par mois pour les 7 pages : la base reste sous la limite pendant plusieurs années.
// sharp est chargé à la demande : si le moteur d'image est indisponible, l'image originale est gardée.

/** Largeur maximale stockée, par usage : vignettes de publication, photo de profil, couverture. */
export const LARGEUR_MAX: Record<'publication' | 'profil' | 'couverture', number> = {
  publication: 600,
  profil: 400,
  couverture: 960,
};
export const QUALITE_WEBP = 62;
/** Photos de publication de plus de 6 mois : vignette d'archive. */
export const JOURS_AVANT_ARCHIVE = 180;
export const LARGEUR_ARCHIVE = 360;
export const QUALITE_ARCHIVE = 55;
const PIXELS_MAX = 40_000_000;

export type Image = { mime: string; contenu: Buffer };

/**
 * Réduit l'image à la largeur donnée et la réencode en WebP. Renvoie l'originale si le résultat n'est pas
 * plus léger, si l'image est un GIF (animation conservée) ou si elle est illisible.
 */
export async function compresserPhoto(image: Image, largeurMax: number, qualite: number = QUALITE_WEBP): Promise<Image> {
  if (image.mime === 'image/gif') return image;
  try {
    const { default: sharp } = await import('sharp');
    const contenu = await sharp(image.contenu, { limitInputPixels: PIXELS_MAX })
      .rotate()
      .resize({ width: largeurMax, withoutEnlargement: true })
      .webp({ quality: qualite })
      .toBuffer();
    return contenu.length < image.contenu.length ? { mime: 'image/webp', contenu } : image;
  } catch {
    return image;
  }
}
