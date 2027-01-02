// Graphiques et miniatures de l'export Excel. Dessinés en SVG aux couleurs de l'application, puis rendus en PNG.
// sharp est chargé à la demande : si le moteur d'image est indisponible, l'export reste complet, sans image.
import { dateCourte } from './export-donnees';

const LARGEUR = 1236;
const HAUTEUR = 576;
const GAUCHE = 150;
const DROITE = 1170;
const HAUT = 200;
const BAS = 468;
const JOUR = 86_400_000;

const COULEUR = {
  vertFonce: '#173F32',
  vert: '#1F5C46',
  terre: '#C2553A',
  or: '#E0A83F',
  orFonce: '#8F6410',
  texte2: '#4F5D56',
  discret: '#6D7A73',
  bordure: '#E1E6E1',
};
const SERIES = ['#1F5C46', '#C2553A', '#E0A83F', '#173F32', '#2F7A57', '#9C3F27', '#8F6410', '#6D7A73'];
const POLICE_TITRE = "Georgia, 'DejaVu Serif', serif";
const POLICE_TEXTE = "Arial, 'DejaVu Sans', sans-serif";

export type PointGraphique = { date: Date; valeur: number | null };
export type SerieGraphique = { nom: string; points: PointGraphique[] };
export type SemaineGraphique = { libelle: string; dateDebut: string; taux: number | null };

const echapper = (texte: string): string =>
  texte.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const fr = (valeur: number, decimales = 0): string =>
  valeur.toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })
    .replace(/[\u202F\u00A0]/g, ' ');

/** Pas « rond » des axes, pour environ quatre intervalles. */
function pasRond(etendue: number): number {
  const brut = etendue / 4;
  if (!(brut > 0)) return 1;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const norme = brut / puissance;
  const rond = norme <= 1 ? 1 : norme <= 2 ? 2 : norme <= 2.5 ? 2.5 : norme <= 5 ? 5 : 10;
  return rond * puissance;
}

function graduations(min: number, max: number, pas: number): number[] {
  const liste: number[] = [];
  for (let v = min; v <= max + pas / 2; v += pas) liste.push(Math.round(v * 1000) / 1000);
  return liste;
}

/** Cadre blanc arrondi, filet tricolore de la livrée en haut. */
function enveloppe(corps: string): string {
  const segment = 372; // (1236 - 2 × 60) / 3
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGEUR}" height="${HAUTEUR}" viewBox="0 0 ${LARGEUR} ${HAUTEUR}">`,
    `<rect x="6" y="6" width="${LARGEUR - 12}" height="${HAUTEUR - 12}" rx="26" fill="#FFFFFF" stroke="${COULEUR.bordure}" stroke-width="2"/>`,
    `<rect x="60" y="30" width="${segment}" height="8" fill="${COULEUR.vert}"/>`,
    `<rect x="${60 + segment}" y="30" width="${segment}" height="8" fill="${COULEUR.terre}"/>`,
    `<rect x="${60 + 2 * segment}" y="30" width="${segment}" height="8" fill="${COULEUR.or}"/>`,
    corps,
    '</svg>',
  ].join('\n');
}

function titres(titre: string, sousTitre: string): string {
  return [
    `<text x="60" y="92" font-family="${POLICE_TITRE}" font-size="40" font-weight="700" fill="${COULEUR.vertFonce}">${echapper(titre)}</text>`,
    `<text x="60" y="130" font-family="${POLICE_TEXTE}" font-size="22" fill="${COULEUR.texte2}">${echapper(sousTitre)}</text>`,
  ].join('\n');
}

function message(texte: string): string {
  return `<text x="${LARGEUR / 2}" y="${(HAUT + BAS) / 2}" text-anchor="middle" font-family="${POLICE_TEXTE}" font-size="28" fill="${COULEUR.discret}">${echapper(texte)}</text>`;
}

function axeVertical(valeurs: number[], vers: (v: number) => number, formater: (v: number) => string): string {
  return valeurs.map((v) => {
    const y = vers(v);
    return [
      `<line x1="${GAUCHE}" y1="${y.toFixed(1)}" x2="${DROITE}" y2="${y.toFixed(1)}" stroke="${COULEUR.bordure}" stroke-width="1.5"/>`,
      `<text x="${GAUCHE - 18}" y="${(y + 7).toFixed(1)}" text-anchor="end" font-family="${POLICE_TEXTE}" font-size="19" fill="${COULEUR.discret}">${echapper(formater(v))}</text>`,
    ].join('\n');
  }).join('\n');
}

function legende(noms: string[]): string {
  let x = GAUCHE;
  return noms.map((nom, i) => {
    const couleur = SERIES[i % SERIES.length] ?? COULEUR.vert;
    const bloc = [
      `<circle cx="${x + 8}" cy="152" r="9" fill="${couleur}"/>`,
      `<text x="${x + 26}" y="160" font-family="${POLICE_TEXTE}" font-size="21" fill="${COULEUR.texte2}">${echapper(nom)}</text>`,
    ].join('\n');
    x += 56 + nom.length * 11;
    return bloc;
  }).join('\n');
}

/** Courbes d'abonnés, une par page. Les relevés absents ne sont pas tracés (jamais ramenés à zéro). */
export function graphiqueAbonnes(series: SerieGraphique[]): string {
  const titre = 'Évolution des abonnés';
  const sousTitre = 'Relevés d’abonnés de la période, page par page';
  const lignes = series
    .map((s) => ({
      nom: s.nom,
      points: s.points
        .filter((p): p is { date: Date; valeur: number } => p.valeur !== null)
        .map((p) => ({ t: p.date.getTime(), v: p.valeur }))
        .sort((a, b) => a.t - b.t),
    }))
    .filter((s) => s.points.length > 0);

  const tous = lignes.flatMap((s) => s.points);
  if (tous.length === 0) {
    return enveloppe(titres(titre, sousTitre) + message('Donnée indisponible pour cette période'));
  }

  let tMin = Math.min(...tous.map((p) => p.t));
  let tMax = Math.max(...tous.map((p) => p.t));
  if (tMax === tMin) {
    tMin -= JOUR / 2;
    tMax += JOUR / 2;
  }
  const vBas = Math.min(...tous.map((p) => p.v));
  const vHaut = Math.max(...tous.map((p) => p.v));
  const marge = Math.max((vHaut - vBas) * 0.25, vHaut * 0.02, 1);
  const pas = pasRond(vHaut + marge - Math.max(0, vBas - marge));
  const vMin = Math.max(0, Math.floor((vBas - marge) / pas) * pas);
  let vMax = Math.ceil((vHaut + marge) / pas) * pas;
  if (vMax <= vMin) vMax = vMin + pas;

  const x = (t: number) => GAUCHE + ((t - tMin) / (tMax - tMin)) * (DROITE - GAUCHE);
  const y = (v: number) => BAS - ((v - vMin) / (vMax - vMin)) * (BAS - HAUT);
  const decimales = pas < 1 ? 1 : 0;

  const grilleY = axeVertical(graduations(vMin, vMax, pas), y, (v) => fr(v, decimales));
  const reperesX = [0, 1, 2, 3, 4]
    .map((i) => tMin + (i / 4) * (tMax - tMin))
    .map((t) => `<text x="${x(t).toFixed(1)}" y="${BAS + 46}" text-anchor="middle" font-family="${POLICE_TEXTE}" font-size="19" fill="${COULEUR.discret}">${dateCourte(new Date(t))}</text>`)
    .join('\n');

  const tracés = lignes.map((s, i) => {
    const couleur = SERIES[i % SERIES.length] ?? COULEUR.vert;
    const premier = s.points[0];
    const dernier = s.points[s.points.length - 1];
    if (!premier || !dernier) return '';
    const chemin = s.points.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
    const aire = lignes.length === 1 && s.points.length > 1
      ? `<path d="${chemin} L${x(dernier.t).toFixed(1)} ${BAS} L${x(premier.t).toFixed(1)} ${BAS} Z" fill="${couleur}" fill-opacity="0.12"/>`
      : '';
    const marques = s.points
      .map((p) => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="6" fill="${couleur}" stroke="#FFFFFF" stroke-width="3"/>`)
      .join('');
    const xd = x(dernier.t);
    const aGauche = xd > DROITE - 140;
    const etiquette = `<text x="${(aGauche ? xd - 18 : xd + 18).toFixed(1)}" y="${(y(dernier.v) - 16).toFixed(1)}" text-anchor="${aGauche ? 'end' : 'start'}" font-family="${POLICE_TEXTE}" font-size="24" font-weight="700" fill="${couleur}">${echapper(fr(dernier.v))}</text>`;
    return `${aire}<path d="${chemin}" fill="none" stroke="${couleur}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>${marques}${etiquette}`;
  }).join('\n');

  return enveloppe([titres(titre, sousTitre), legende(lignes.map((s) => s.nom)), grilleY, reperesX, tracés].join('\n'));
}

/** Engagement moyen par semaine : une barre par semaine, moyenne de la période en pointillés. */
export function graphiqueEngagementHebdo(semaines: SemaineGraphique[], moyenne: number | null): string {
  const titre = 'Engagement moyen par semaine';
  const sousTitre = '(J’aime + commentaires + partages) ÷ portée'
    + (moyenne === null ? '' : ` · pointillés or : moyenne ${fr(moyenne * 100, 2)} %`);
  const mesures = semaines.filter((s) => s.taux !== null);
  if (semaines.length === 0 || mesures.length === 0) {
    return enveloppe(titres(titre, sousTitre) + message('Donnée indisponible pour cette période'));
  }

  const max = Math.max(...mesures.map((s) => (s.taux ?? 0) * 100));
  const pas = pasRond(max * 1.15);
  const vMax = Math.max(pas, Math.ceil((max * 1.15) / pas) * pas);
  const n = semaines.length;
  const largeurCase = (DROITE - GAUCHE) / n;
  const largeurBarre = Math.min(96, largeurCase * 0.62);
  const compact = n > 20;
  const y = (v: number) => BAS - (v / vMax) * (BAS - HAUT);

  const grilleY = axeVertical(graduations(0, vMax, pas), y, (v) => `${fr(v, pas < 1 ? 1 : 0)} %`);

  const barres = semaines.map((s, i) => {
    const cx = GAUCHE + (i + 0.5) * largeurCase;
    const etiquetteBas = [
      `<text x="${cx.toFixed(1)}" y="${BAS + 40}" text-anchor="middle" font-family="${POLICE_TEXTE}" font-size="${compact ? 16 : 20}" font-weight="700" fill="${COULEUR.texte2}">${echapper(s.libelle)}</text>`,
      compact ? '' : `<text x="${cx.toFixed(1)}" y="${BAS + 66}" text-anchor="middle" font-family="${POLICE_TEXTE}" font-size="17" fill="${COULEUR.discret}">${echapper(s.dateDebut)}</text>`,
    ].join('\n');
    if (s.taux === null) {
      return [
        `<text x="${cx.toFixed(1)}" y="${(BAS - 14).toFixed(1)}" text-anchor="middle" font-family="${POLICE_TEXTE}" font-size="22" fill="${COULEUR.discret}">—</text>`,
        etiquetteBas,
      ].join('\n');
    }
    const v = s.taux * 100;
    const h = (v / vMax) * (BAS - HAUT);
    return [
      `<rect x="${(cx - largeurBarre / 2).toFixed(1)}" y="${(BAS - h).toFixed(1)}" width="${largeurBarre.toFixed(1)}" height="${h.toFixed(1)}" rx="8" fill="${COULEUR.terre}"/>`,
      `<text x="${cx.toFixed(1)}" y="${(BAS - h - 12).toFixed(1)}" text-anchor="middle" font-family="${POLICE_TEXTE}" font-size="${compact ? 16 : 21}" font-weight="700" fill="${COULEUR.vertFonce}">${echapper(fr(v, 2))} %</text>`,
      etiquetteBas,
    ].join('\n');
  }).join('\n');

  let ligneMoyenne = '';
  if (moyenne !== null) {
    const yMoyenne = y(moyenne * 100);
    ligneMoyenne = [
      `<line x1="${GAUCHE}" y1="${yMoyenne.toFixed(1)}" x2="${DROITE}" y2="${yMoyenne.toFixed(1)}" stroke="${COULEUR.or}" stroke-width="3" stroke-dasharray="14 10"/>`,
    ].join('\n');
  }

  return enveloppe([titres(titre, sousTitre), grilleY, barres, ligneMoyenne].join('\n'));
}

/** Rend un SVG en PNG. Renvoie null si le moteur d'image est indisponible. */
/** Bibliothèque d'images réglée pour la mémoire du serveur gratuit : pas de cache, un seul fil de calcul. */
async function sharpEconome() {
  const { default: sharp } = await import('sharp');
  sharp.cache(false);
  sharp.concurrency(1);
  return sharp;
}

export async function versPng(svg: string): Promise<Buffer | null> {
  try {
    const sharp = await sharpEconome();
    return await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  } catch (erreur) {
    console.warn('Graphique non généré :', erreur);
    return null;
  }
}

/** Miniature carrée en JPEG (photos de publication et de profil). Renvoie null si l'image est illisible. */
export async function miniatureJpeg(contenu: Buffer, cote = 240): Promise<Buffer | null> {
  try {
    const sharp = await sharpEconome();
    return await sharp(contenu)
      .rotate()
      .resize(cote, cote, { fit: 'cover', position: 'centre' })
      .flatten({ background: '#FFFFFF' })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch (erreur) {
    console.warn('Miniature non générée :', erreur);
    return null;
  }
}
