// Lecture des pixels d’une image enregistrée (sharp). Calculs sur une version réduite à 800 px de large.
import type { StatsImage } from './image-facteurs';

const LARGEUR_ANALYSE = 800;
const PIXELS_MAX = 80_000_000;

/** Mesure luminosité, contraste et netteté d’une image. Lève une erreur si les octets ne sont pas une image. */
export async function mesurerImage(octets: Buffer): Promise<StatsImage> {
  // Chargement à la demande : si le module natif ne charge pas, le reste de l’API démarre quand même.
  const { default: sharp } = await import('sharp');
  const meta = await sharp(octets, { limitInputPixels: PIXELS_MAX }).metadata();
  // Une rotation EXIF de 90° (orientations 5 à 8) inverse largeur et hauteur.
  const pivote = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
  const largeurOrigine = (pivote ? meta.height : meta.width) ?? 0;
  const hauteurOrigine = (pivote ? meta.width : meta.height) ?? 0;

  const { data, info } = await sharp(octets, { limitInputPixels: PIXELS_MAX })
    .rotate()
    .greyscale()
    .resize({ width: LARGEUR_ANALYSE, withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const n = w * h;
  let somme = 0;
  for (let i = 0; i < n; i += 1) somme += data[i] ?? 0;
  const moyenne = n > 0 ? somme / n : 0;
  let variance = 0;
  for (let i = 0; i < n; i += 1) variance += ((data[i] ?? 0) - moyenne) ** 2;
  const ecart = n > 0 ? Math.sqrt(variance / n) : 0;

  // Laplacien sur l’intérieur de l’image : sa variance mesure la quantité de contours nets.
  let sommeL = 0;
  let sommeLCarre = 0;
  let nombre = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const l = 4 * (data[i] ?? 0) - (data[i - 1] ?? 0) - (data[i + 1] ?? 0) - (data[i - w] ?? 0) - (data[i + w] ?? 0);
      sommeL += l;
      sommeLCarre += l * l;
      nombre += 1;
    }
  }
  const moyenneL = nombre > 0 ? sommeL / nombre : 0;
  const varianceL = nombre > 0 ? sommeLCarre / nombre - moyenneL * moyenneL : 0;

  return {
    largeur: largeurOrigine,
    hauteur: hauteurOrigine,
    ratio: h > 0 ? w / h : 0,
    luminosite: moyenne / 255,
    contraste: Math.min(1, ecart / 128),
    nettete: Math.max(0, varianceL),
  };
}
