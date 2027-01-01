// Compression des photos venues de Facebook avant stockage : la base gratuite (Neon) est limitée à 1 Go.
// Seules les photos de Meta sont réduites. Les captures ajoutées à la main restent intactes : elles servent
// aux conseils de qualité photo (définition, netteté).
// sharp est chargé à la demande : si le moteur d'image est indisponible, l'image originale est gardée.

/** Largeur maximale stockée, par usage : vignettes de publication, photo de profil, couverture. */
export const LARGEUR_MAX: Record<'publication' | 'profil' | 'couverture', number> = {
  publication: 720,
  profil: 400,
  couverture: 960,
};
export const QUALITE_WEBP = 70;
const PIXELS_MAX = 40_000_000;

export type Image = { mime: string; contenu: Buffer };

/**
 * Réduit l'image à la largeur donnée et la réencode en WebP. Renvoie l'originale si le résultat n'est pas
 * plus léger, si l'image est un GIF (animation conservée) ou si elle est illisible.
 */
export async function compresserPhoto(image: Image, largeurMax: number): Promise<Image> {
  if (image.mime === 'image/gif') return image;
  try {
    const { default: sharp } = await import('sharp');
    const contenu = await sharp(image.contenu, { limitInputPixels: PIXELS_MAX })
      .rotate()
      .resize({ width: largeurMax, withoutEnlargement: true })
      .webp({ quality: QUALITE_WEBP })
      .toBuffer();
    return contenu.length < image.contenu.length ? { mime: 'image/webp', contenu } : image;
  } catch {
    return image;
  }
}
