// Classeur Excel de l'export. Mêmes chiffres que l'écran (export-donnees.ts).
// Les totaux sont des formules Excel qui se recalculent à l'ouverture ; leur valeur déjà calculée est enregistrée
// pour que les aperçus (téléphone, messagerie) affichent le bon chiffre sans recalcul.
import ExcelJS from 'exceljs';
import {
  bornesPeriode, classerPublications, DECALAGE_MADAGASCAR_MS, heureLocale, TAILLE_CLASSEMENT,
  type DonneesExport, type PublicationExport, type SerieAbonnes,
} from './export-donnees';
import { graphiqueAbonnes, graphiqueEngagementHebdo, miniatureJpeg, versPng, type SemaineGraphique } from './export-graphiques';
import { libelleManquant, texteIndisponibles } from './mesure';

const JOUR = 86_400_000;
/** Numéro de série Excel du 1er janvier 1970 (les dates Excel comptent à partir de 1900). */
const EPOQUE_EXCEL = 25_569;
const INDISPONIBLE = 'Donnée indisponible';
const A_COMPLETER = 'À compléter';
const TIRET = '—';

/**
 * ExcelJS déclare son propre type `Buffer`, qui n’est pas celui de Node : ses fonctions l’attendent sous une
 * forme ArrayBuffer. La conversion est faite à un seul endroit, avec une copie des octets.
 */
export type TamponExcel = Parameters<ExcelJS.Workbook['xlsx']['load']>[0];
export function versTamponExcel(octets: Uint8Array): TamponExcel {
  return Buffer.from(octets) as unknown as TamponExcel;
}

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const CRENEAUX = ['Nuit (22 h–6 h)', 'Matin (6 h–11 h)', 'Midi (11 h–14 h)', 'Après-midi (14 h–18 h)', 'Soir (18 h–22 h)'];
const STATUT_CAPTURE: Record<string, string> = {
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  capturee: 'Capturée',
  capturee_en_retard: 'Capturée en retard',
  en_retry: 'Nouvelle tentative',
  echec_definitif: 'Échec définitif',
};
const EN_ATTENTE = new Set(['planifiee', 'en_cours', 'en_retry']);
const TYPE_ALERTE: Record<string, string> = {
  capture_tardive: 'Publication détectée tard',
  erreur_permission: 'Accès Meta refusé',
  collecte_echouee: 'Collecte échouée',
  collecte_en_retry: 'Nouvelle tentative de collecte',
  donnee_indisponible: 'Donnée indisponible',
  collecte_arretee: 'Collecte arrêtée',
  base_expiration: 'Base de données à migrer',
  page_silencieuse: 'Page sans publication récente',
  objectif_en_retard: 'Objectif en retard',
  publication_forte: 'Publication qui a fortement marché',
};
const STATUT_ALERTE: Record<string, string> = { ouverte: 'Ouverte', vue: 'Vue', resolue: 'Résolue' };
/** État Cap 2027 (rythme réel ÷ rythme requis) : remplace l'ancien statut quand il est calculé. */
const ETAT_CAP: Record<string, { libelle: string; fond: string; texte: string }> = {
  atteint: { libelle: 'Objectif atteint', fond: 'FFDFF1E8', texte: 'FF1F5C46' },
  en_avance: { libelle: 'En avance', fond: 'FFDFF1E8', texte: 'FF1F5C46' },
  dans_le_rythme: { libelle: 'Dans le rythme', fond: 'FFDFF1E8', texte: 'FF1F5C46' },
  a_accelerer: { libelle: 'À accélérer', fond: 'FFFBEFD2', texte: 'FF8F6410' },
  en_retard: { libelle: 'En retard', fond: 'FFF7DED7', texte: 'FF9C3F27' },
  a_completer: { libelle: A_COMPLETER, fond: 'FFEEF0EE', texte: 'FF6D7A73' },
};
const NIVEAU_LEVIER: Record<string, { libelle: string; fond: string; texte: string }> = {
  alerte: { libelle: 'Priorité', fond: 'FFF7DED7', texte: 'FF9C3F27' },
  attention: { libelle: 'À améliorer', fond: 'FFFBEFD2', texte: 'FF8F6410' },
  succes: { libelle: 'Acquis', fond: 'FFDFF1E8', texte: 'FF1F5C46' },
};
const FORMAT_PROGRAMME: Record<string, { libelle: string; fond: string; texte: string }> = {
  reel: { libelle: 'Reel', fond: 'FFF7DED7', texte: 'FF9C3F27' },
  collaboration: { libelle: 'Reel en collaboration', fond: 'FFFBEFD2', texte: 'FF8F6410' },
  album: { libelle: 'Album', fond: 'FFDFF1E8', texte: 'FF1F5C46' },
  photo: { libelle: 'Photo', fond: 'FFEEF0EE', texte: 'FF4F5D56' },
};
const STATUT_OBJECTIF: Record<string, string> = {
  en_avance: 'En avance',
  dans_les_temps: 'Dans les temps',
  en_retard: 'En retard',
  a_completer: A_COMPLETER,
};
/** Appel à l’action détecté dans le texte, par ordre de priorité. */
const APPELS: [RegExp, string][] = [
  [/partag/i, 'Partager'],
  [/commen/i, 'Commenter'],
  [/(inscri|réserv|particip|rejoign)/i, 'S’inscrire ou participer'],
  [/(contact|écrivez|envoyez|appelez|message)/i, 'Contacter'],
  [/(abonn|suivez)/i, 'Suivre la page'],
  [/(cliquez|cliquer|découvr|lisez|regardez|visitez|lien|téléchargez)/i, 'Découvrir ou cliquer'],
];

const COULEUR = {
  vertFonce: 'FF173F32',
  vert: 'FF1F5C46',
  terre: 'FFC2553A',
  or: 'FFE0A83F',
  creme: 'FFF4F5F2',
  blanc: 'FFFFFFFF',
  zebre: 'FFF8F9F7',
  bordure: 'FFE1E6E1',
  texte: 'FF17201C',
  texte2: 'FF4F5D56',
  discret: 'FF6D7A73',
  vertClair: 'FFDFF1E8',
  orClair: 'FFFBEFD2',
  terreClair: 'FFF7DED7',
  grisClair: 'FFEEF0EE',
  vertTexte: 'FF1F5C46',
  orTexte: 'FF8F6410',
  terreTexte: 'FF9C3F27',
  heatMin: 'FFFBEEE8',
  heatMax: 'FF9FD4B9',
};
const POLICE = { titre: 'Georgia', corps: 'Calibri' };
const MISE_EN_PAGE: Partial<ExcelJS.PageSetup> = {
  paperSize: 9,
  orientation: 'landscape',
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
};
const PIED_PAGE = { oddFooter: '&L&8Pilotage des réseaux&R&8Page &P sur &N' };

// ---------------------------------------------------------------- Dates, nombres, textes

const deux = (n: number): string => String(n).padStart(2, '0');
const fr = (valeur: number, decimales = 0): string =>
  valeur.toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })
    .replace(/[\u202F\u00A0]/g, ' ');
const pourcent = (taux: number, decimales = 2): string => `${fr(taux * 100, decimales)} %`;
const pluriel = (n: number, mot: string): string => `${n} ${mot}${n > 1 ? 's' : ''}`;
const nombreFr = (n: number): string => new Intl.NumberFormat('fr-FR').format(n);
const naif = (date: Date): Date => heureLocale(date);
/** Numéro de série Excel de l’heure de Madagascar (partie entière = jour, partie décimale = heure). */
const serieDe = (date: Date): number => naif(date).getTime() / JOUR + EPOQUE_EXCEL;
const libelleDate = (date: Date): string => {
  const l = naif(date);
  return `${deux(l.getUTCDate())}/${deux(l.getUTCMonth() + 1)}/${l.getUTCFullYear()}`;
};
const libelleHeure = (date: Date): string => {
  const l = naif(date);
  return `${deux(l.getUTCHours())}:${deux(l.getUTCMinutes())}`;
};
const heureDe = (date: Date): number => naif(date).getUTCHours();
const nomJour = (date: Date): string => JOURS[(naif(date).getUTCDay() + 6) % 7] ?? '';
const libelleMois = (annee: number, mois: number): string => `${annee} · ${MOIS[mois] ?? ''}`;
const libelleMoisDe = (date: Date): string => {
  const l = naif(date);
  return libelleMois(l.getUTCFullYear(), l.getUTCMonth());
};
const formatIso = (iso: string): string => {
  const [annee, mois, jour] = iso.split('-');
  return annee && mois && jour ? `${jour}/${mois}/${annee}` : iso;
};
/**
 * Texte sur une ligne. Les lettres « stylisées » (𝗚𝗿𝗮𝘀, 𝘪𝘵𝘢𝘭𝘪𝘲𝘶𝘦…) deviennent des lettres normales (NFKC) :
 * les polices d'Excel ne les ont pas toujours et elles s'affichent alors en carrés vides.
 */
const texteUnLigne = (texte: string | null): string => (texte ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const extrait = (texte: string, max = 90): string => {
  const propre = texteUnLigne(texte);
  return propre.length > max ? `${propre.slice(0, max).trimEnd()}…` : propre;
};

export function creneauDe(heure: number): string {
  if (heure >= 6 && heure < 11) return 'Matin (6 h–11 h)';
  if (heure >= 11 && heure < 14) return 'Midi (11 h–14 h)';
  if (heure >= 14 && heure < 18) return 'Après-midi (14 h–18 h)';
  if (heure >= 18 && heure < 22) return 'Soir (18 h–22 h)';
  return 'Nuit (22 h–6 h)';
}

/** Semaine ISO (lundi au dimanche) : libellé AAAA-Snn et lundi (en millisecondes, heure de Madagascar). */
export function semaineIso(date: Date): { annee: number; numero: number; libelle: string; lundiNaif: number } {
  const l = naif(date);
  const jour = Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate());
  const numJour = (new Date(jour).getUTCDay() + 6) % 7;
  const jeudi = jour + (3 - numJour) * JOUR;
  const annee = new Date(jeudi).getUTCFullYear();
  const numero = Math.floor((jeudi - Date.UTC(annee, 0, 1)) / JOUR / 7) + 1;
  return { annee, numero, libelle: `${annee}-S${deux(numero)}`, lundiNaif: jour - numJour * JOUR };
}

function semainesDe(debut: Date, fin: Date): { libelle: string; lundiNaif: number }[] {
  const liste: { libelle: string; lundiNaif: number }[] = [];
  const dernier = semaineIso(fin).lundiNaif;
  for (let t = semaineIso(debut).lundiNaif; t <= dernier; t += 7 * JOUR) {
    liste.push({ libelle: semaineIso(new Date(t - DECALAGE_MADAGASCAR_MS)).libelle, lundiNaif: t });
  }
  return liste;
}

function moisDe(debut: Date, fin: Date): { libelle: string; debutNaif: number; finNaif: number }[] {
  const a = naif(debut);
  const b = naif(fin);
  const liste: { libelle: string; debutNaif: number; finNaif: number }[] = [];
  let annee = a.getUTCFullYear();
  let mois = a.getUTCMonth();
  while (annee < b.getUTCFullYear() || (annee === b.getUTCFullYear() && mois <= b.getUTCMonth())) {
    liste.push({
      libelle: libelleMois(annee, mois),
      debutNaif: Date.UTC(annee, mois, 1),
      finNaif: Date.UTC(annee, mois + 1, 1),
    });
    mois += 1;
    if (mois > 11) {
      mois = 0;
      annee += 1;
    }
  }
  return liste;
}

// ---------------------------------------------------------------- Agrégats

type Agregat = {
  n: number;
  likes: number | null;
  commentaires: number | null;
  partages: number | null;
  taux: number | null;
  tauxMax: number | null;
};

function somme(valeurs: (number | null)[]): number | null {
  const presentes = valeurs.filter((v): v is number => v !== null);
  return presentes.length === 0 ? null : presentes.reduce((s, v) => s + v, 0);
}

function moyenne(valeurs: number[]): number | null {
  return valeurs.length === 0 ? null : valeurs.reduce((s, v) => s + v, 0) / valeurs.length;
}

function agreger(pubs: PublicationExport[]): Agregat {
  const tauxPresents = pubs.map((p) => p.taux).filter((t): t is number => t !== null);
  return {
    n: pubs.length,
    likes: somme(pubs.map((p) => p.likes)),
    commentaires: somme(pubs.map((p) => p.commentaires)),
    partages: somme(pubs.map((p) => p.partages)),
    taux: moyenne(tauxPresents),
    tauxMax: tauxPresents.length === 0 ? null : Math.max(...tauxPresents),
  };
}

/** Valeur d’un agrégat : « — » s’il n’y a aucune publication, « Donnée indisponible » s’il n’y a aucune mesure. */
const valeurAgregat = (n: number, valeur: number | null): number | string =>
  n === 0 ? TIRET : valeur ?? INDISPONIBLE;

/** Meilleur groupe (taux moyen le plus haut) parmi les groupes d’au moins `minimum` publications mesurées. */
function meilleurGroupe(
  pubs: PublicationExport[],
  cle: (p: PublicationExport) => string | null,
  minimum: number,
): { cle: string; agg: Agregat } | null {
  const groupes = new Map<string, PublicationExport[]>();
  for (const p of pubs) {
    const k = cle(p);
    if (k === null) continue;
    groupes.set(k, [...(groupes.get(k) ?? []), p]);
  }
  let meilleur: { cle: string; agg: Agregat } | null = null;
  for (const [k, liste] of groupes) {
    const agg = agreger(liste);
    if (agg.n < minimum || agg.taux === null) continue;
    if (!meilleur || agg.taux > (meilleur.agg.taux ?? -1)) meilleur = { cle: k, agg };
  }
  return meilleur;
}

/** Abonnés totaux à un instant (heure de Madagascar) : dernier relevé connu de chaque page, sommé. */
function abonnesA(series: SerieAbonnes[], instantNaif: number): number | null {
  let total = 0;
  let trouve = false;
  for (const serie of series) {
    let dernier: number | null = null;
    for (const point of serie.points) {
      if (point.abonnes !== null && heureLocale(point.date).getTime() < instantNaif) dernier = point.abonnes;
    }
    if (dernier !== null) {
      total += dernier;
      trouve = true;
    }
  }
  return trouve ? total : null;
}

// ---------------------------------------------------------------- Mise en forme

const remplir = (argb: string): ExcelJS.FillPattern => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const lettre = (colonne: number): string => String.fromCharCode(64 + colonne);

type Style = {
  format?: string;
  gras?: boolean;
  italique?: boolean;
  couleur?: string;
  fond?: string;
  horizontal?: 'left' | 'center' | 'right';
  retour?: boolean;
  taille?: number;
  police?: string;
  pasDeBordure?: boolean;
  reduire?: boolean;
};

/** Libellés d'une valeur absente : petit texte gris, sur deux lignes si besoin, pour ne jamais déborder sur la cellule voisine. */
const LIBELLES_ABSENTS = new Set([INDISPONIBLE, A_COMPLETER, 'En attente', 'En retard', 'Mesure non réalisée']);
const estLibelleAbsent = (valeur: unknown): boolean =>
  typeof valeur === 'string' &&
  (LIBELLES_ABSENTS.has(valeur) || valeur.startsWith('Prévue le ') || valeur.startsWith('En attente de mesure'));

// Objets de style partagés : des milliers de cellules ont la même police, le même alignement et la même bordure.
// Un objet par combinaison (jamais modifié ensuite) au lieu d'un objet par cellule : l'export des 7 pages
// dépassait la mémoire du serveur gratuit (512 Mo) et le faisait redémarrer.
const stylesPartages = new Map<string, unknown>();
function partage<T>(cle: string, creer: () => T): T {
  let v = stylesPartages.get(cle) as T | undefined;
  if (v === undefined) { v = Object.freeze(creer()) as T; stylesPartages.set(cle, v); }
  return v;
}
const BORDURE_FINE = Object.freeze({ bottom: Object.freeze({ style: 'thin', color: Object.freeze({ argb: COULEUR.bordure }) }) }) as Partial<ExcelJS.Borders>;

function ecrire(ws: ExcelJS.Worksheet, ligne: number, colonne: number, valeur: ExcelJS.CellValue, style: Style = {}): ExcelJS.Cell {
  const cellule = ws.getCell(ligne, colonne);
  cellule.value = valeur;
  // Pour une formule, c'est le résultat affiché qui compte.
  const affiche: unknown = typeof valeur === 'object' && valeur !== null && 'formula' in valeur
    ? (valeur as { result?: unknown }).result
    : valeur;
  const absent = estLibelleAbsent(affiche);
  const nom = style.police ?? POLICE.corps;
  const taille = style.taille ?? (absent ? 9 : 10);
  const gras = style.gras ?? false;
  const italique = style.italique ?? absent;
  const couleur = absent ? COULEUR.discret : (style.couleur ?? COULEUR.texte);
  cellule.font = partage(`f|${nom}|${taille}|${gras}|${italique}|${couleur}`, () => ({
    name: nom, size: taille, bold: gras, italic: italique, color: { argb: couleur },
  })) as Partial<ExcelJS.Font>;
  const horizontal = style.horizontal ?? 'left';
  const retour = style.retour ?? absent;
  const reduire = style.reduire ?? false;
  cellule.alignment = partage(`a|${horizontal}|${retour}|${reduire}`, () => ({
    vertical: 'middle',
    horizontal,
    // Un petit retrait sur les côtés sépare les cellules voisines : les textes ne se touchent plus.
    indent: horizontal === 'center' ? 0 : 1,
    wrapText: retour,
    shrinkToFit: reduire,
  })) as Partial<ExcelJS.Alignment>;
  if (style.fond) cellule.fill = partage(`r|${style.fond}`, () => remplir(style.fond as string));
  if (style.format) cellule.numFmt = style.format;
  if (!style.pasDeBordure) cellule.border = BORDURE_FINE;
  return cellule;
}

function entetes(ws: ExcelJS.Worksheet, ligne: number, titres: string[], hauteur = 34): void {
  ws.getRow(ligne).height = hauteur;
  titres.forEach((titre, i) => {
    const cellule = ws.getCell(ligne, i + 1);
    cellule.value = titre;
    cellule.font = { name: POLICE.corps, size: 10, bold: true, color: { argb: COULEUR.blanc } };
    cellule.fill = remplir(COULEUR.vertFonce);
    cellule.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cellule.border = { bottom: { style: 'medium', color: { argb: COULEUR.or } } };
  });
}

/** Filet tricolore de la livrée (vert, terracotta, or), sur la largeur utile de la feuille. */
function livree(ws: ExcelJS.Worksheet, ligne: number, colonnes: number): void {
  ws.getRow(ligne).height = 6;
  for (let c = 1; c <= colonnes; c++) {
    const position = (c - 1) / colonnes;
    const argb = position < 1 / 3 ? COULEUR.vert : position < 2 / 3 ? COULEUR.terre : COULEUR.or;
    ws.getCell(ligne, c).fill = remplir(argb);
  }
}

function titreFeuille(ws: ExcelJS.Worksheet, colonnes: number, titre: string, sousTitre: string): void {
  const derniere = lettre(colonnes);
  ws.mergeCells(`A1:${derniere}1`);
  const t = ws.getCell('A1');
  t.value = titre;
  t.font = { name: POLICE.titre, size: 20, bold: true, color: { argb: COULEUR.vertFonce } };
  t.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 36;
  ws.mergeCells(`A2:${derniere}2`);
  const s = ws.getCell('A2');
  s.value = sousTitre;
  s.font = { name: POLICE.corps, size: 11, color: { argb: COULEUR.texte2 } };
  s.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 22;
  livree(ws, 3, colonnes);
  ws.getRow(3).height = 6;
}

function largeurs(ws: ExcelJS.Worksheet, valeurs: number[]): void {
  ws.columns = valeurs.map((width) => ({ width }));
}

function miseEnPage(ws: ExcelJS.Worksheet): void {
  ws.pageSetup = { ...ws.pageSetup, ...MISE_EN_PAGE };
  ws.headerFooter = { ...PIED_PAGE };
}

const STYLE_FEUILLE = { views: [{ showGridLines: false }] };

// ---------------------------------------------------------------- Classeur

export async function construireClasseurPilotage(donnees: DonneesExport): Promise<Buffer> {
  const { periode, genereLe, pages, publications, releves = [], abonnes, alertes, miniatures, profil } = donnees;
  const relevesTotal = donnees.relevesTotal ?? releves.length;
  const { debut, fin } = bornesPeriode(periode);
  const du = formatIso(periode.du);
  const au = formatIso(periode.au);
  const nPub = publications.length;
  const derniere = Math.max(6, 5 + nPub);
  const P = {
    page: `Publications!$B$6:$B$${derniere}`,
    jour: `Publications!$G$6:$G$${derniere}`,
    heure: `Publications!$E$6:$E$${derniere}`,
    creneau: `Publications!$F$6:$F$${derniere}`,
    mois: `Publications!$H$6:$H$${derniere}`,
    semaine: `Publications!$I$6:$I$${derniere}`,
    likes: `Publications!$L$6:$L$${derniere}`,
    commentaires: `Publications!$M$6:$M$${derniere}`,
    partages: `Publications!$N$6:$N$${derniere}`,
    taux: `Publications!$Q$6:$Q$${derniere}`,
  };

  const classement = classerPublications(publications).slice(0, TAILLE_CLASSEMENT);
  const agregatGlobal = agreger(publications);
  const mesurees = publications.filter((p) => p.taux !== null);
  const meilleure = classement[0] ?? null;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Pilotage des réseaux';
  wb.created = genereLe;
  wb.modified = genereLe;
  wb.calcProperties = { ...wb.calcProperties, fullCalcOnLoad: true };

  const wsTb = wb.addWorksheet('Tableau de bord', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.vert } } });
  // Cap 2027, leviers et programme : juste après le tableau de bord, car ce sont les feuilles qui servent à agir.
  const cap = donnees.cap ?? [];
  const programmes = donnees.programmes ?? [];
  const capParCode = new Map(cap.map((c) => [c.code, c] as const));
  const wsCap = cap.length > 0
    ? wb.addWorksheet('Cap 2027', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }], properties: { tabColor: { argb: COULEUR.or } } })
    : null;
  const wsLev = cap.length > 0
    ? wb.addWorksheet('Leviers', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }], properties: { tabColor: { argb: COULEUR.terre } } })
    : null;
  const wsProg = programmes.length > 0
    ? wb.addWorksheet('Programme', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }], properties: { tabColor: { argb: COULEUR.vert } } })
    : null;
  const wsPub = wb.addWorksheet('Publications', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 5, topLeftCell: 'C6', activeCell: 'C6', showGridLines: false }],
    properties: { tabColor: { argb: COULEUR.or } },
  });
  const wsEv = wb.addWorksheet('Évolution', {
    views: [{ state: 'frozen', xSplit: 1, ySplit: 5, topLeftCell: 'B6', activeCell: 'B6', showGridLines: false }],
    properties: { tabColor: { argb: COULEUR.vert } },
  });
  const wsCl = wb.addWorksheet('Classement', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.terre } } });
  const wsSe = wb.addWorksheet('Semaines', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.vertClair } } });
  const wsMo = wb.addWorksheet('Mois', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.vertClair } } });
  const wsJh = wb.addWorksheet('Jours et heures', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.orClair } } });
  const wsAb = wb.addWorksheet('Abonnés', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.vertFonce } } });
  const wsAl = wb.addWorksheet('Alertes', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.terre } } });
  const wsNo = wb.addWorksheet('Notes', { ...STYLE_FEUILLE, properties: { tabColor: { argb: COULEUR.discret } } });

  // ------------------------------------------------------------ Publications
  // Largeurs pensées pour que « Donnée indisponible » tienne sur deux lignes sans déborder.
  const colonnesPub = [6, 18, 12, 9, 9, 22, 11, 16, 11, 12, 62, 15, 15, 15, 15, 15, 16, 17, 15, 17, 22, 42, 11, 16];
  largeurs(wsPub, colonnesPub);
  // « Heure (h) » sert aux calculs de la feuille « Jours et heures » : masquée pour la lisibilité, toujours présente.
  wsPub.getColumn(5).hidden = true;
  miseEnPage(wsPub);
  titreFeuille(wsPub, 24, 'Publications : détail complet',
    `${pluriel(nPub, 'publication')} du ${du} au ${au}${periode.page ? ` · ${periode.page}` : ''} · heure de Madagascar · édité le ${libelleDate(genereLe)} à ${libelleHeure(genereLe)}`);
  wsPub.mergeCells('A4:B4');
  ecrire(wsPub, 4, 1, { formula: `SUBTOTAL(3,B6:B${derniere})`, result: nPub }, {
    format: '0 "publications affichées"', gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.vertClair,
    horizontal: 'center', taille: 10, pasDeBordure: true,
  });
  wsPub.getCell('B4').fill = remplir(COULEUR.vertClair);
  wsPub.mergeCells('C4:K4');
  ecrire(wsPub, 4, 3, 'Totaux du tableau affiché (ils s’adaptent aux filtres) →', {
    italique: true, couleur: COULEUR.texte2, horizontal: 'right', pasDeBordure: true,
  });
  const totauxAffiches: [string, string, string][] = [
    ['L', 'likes', 'J’aime'],
    ['M', 'commentaires', 'Commentaires'],
    ['N', 'partages', 'Partages'],
  ];
  const sommesAffichees = {
    likes: agregatGlobal.likes,
    commentaires: agregatGlobal.commentaires,
    partages: agregatGlobal.partages,
  };
  for (const [col, cle] of totauxAffiches) {
    const idx = col.charCodeAt(0) - 64;
    const valeur = sommesAffichees[cle as 'likes' | 'commentaires' | 'partages'];
    ecrire(wsPub, 4, idx, {
      formula: `IF(COUNT(${col}6:${col}${derniere})=0,"${INDISPONIBLE}",SUBTOTAL(9,${col}6:${col}${derniere}))`,
      result: nPub === 0 ? TIRET : valeur ?? INDISPONIBLE,
    }, { format: '#,##0', gras: true, horizontal: 'center', couleur: COULEUR.vertFonce, pasDeBordure: true });
  }
  ecrire(wsPub, 4, 15, {
    formula: `IF(COUNT(O6:O${derniere})=0,"${INDISPONIBLE}",SUBTOTAL(9,O6:O${derniere}))`,
    result: nPub === 0 ? TIRET : somme(publications.map((p) => p.vues)) ?? INDISPONIBLE,
  }, { format: '#,##0', gras: true, horizontal: 'center', couleur: COULEUR.vertFonce, pasDeBordure: true });
  ecrire(wsPub, 4, 16, {
    formula: `IF(COUNT(P6:P${derniere})=0,"${INDISPONIBLE}",SUBTOTAL(9,P6:P${derniere}))`,
    result: nPub === 0 ? TIRET : somme(publications.map((p) => p.portee)) ?? INDISPONIBLE,
  }, { format: '#,##0', gras: true, horizontal: 'center', couleur: COULEUR.vertFonce, pasDeBordure: true });
  ecrire(wsPub, 4, 17, {
    formula: `IF(COUNT(Q6:Q${derniere})=0,"${INDISPONIBLE}",SUBTOTAL(1,Q6:Q${derniere}))`,
    result: nPub === 0 ? TIRET : agregatGlobal.taux ?? INDISPONIBLE,
  }, { format: '0.00%', gras: true, horizontal: 'center', couleur: COULEUR.vertFonce, pasDeBordure: true });
  wsPub.getRow(4).height = 24;

  entetes(wsPub, 5, [
    'N°', 'Page', 'Date', 'Heure', 'Heure (h)', 'Créneau', 'Jour', 'Mois', 'Semaine', 'Format', 'Texte',
    'J’aime', 'Commentaires', 'Partages', 'Vues', 'Portée', 'Taux d’engagement', 'Base du taux',
    'Indice vs moyenne', 'Abonnés à la capture', 'Statut de capture', 'Métriques indisponibles', 'Photo',
    'Lien vers la publication',
  ], 42);

  if (nPub === 0) {
    ecrire(wsPub, 6, 2, 'Aucune publication sur la période', { italique: true, couleur: COULEUR.discret });
  }
  const maintenant = new Date();
  publications.forEach((p, i) => {
    const r = 6 + i;
    wsPub.getRow(r).height = 40; // jusqu'à trois lignes de texte, même hauteur pour toutes les publications
    const fond = i % 2 === 1 ? COULEUR.zebre : undefined;
    const s = { fond };
    const serie = serieDe(p.publieeUtc);
    const heure = heureDe(p.publieeUtc);
    const dateSerie = Math.floor(serie);
    const indice = p.taux !== null && agregatGlobal.taux !== null && agregatGlobal.taux > 0
      ? p.taux / agregatGlobal.taux
      : null;
    const etat = { statut: p.statutCapture, echeance: p.echeance, maintenant };
    const tauxAffiche: number | string = p.taux ?? libelleManquant(etat);

    ecrire(wsPub, r, 1, i + 1, { ...s, horizontal: 'center', couleur: COULEUR.discret });
    ecrire(wsPub, r, 2, p.page, { ...s, gras: true });
    ecrire(wsPub, r, 3, dateSerie, { ...s, format: 'dd/mm/yyyy', horizontal: 'center' });
    ecrire(wsPub, r, 4, serie - dateSerie, { ...s, format: 'hh:mm', horizontal: 'center' });
    ecrire(wsPub, r, 5, heure, { ...s, horizontal: 'center', couleur: COULEUR.discret });
    ecrire(wsPub, r, 6, creneauDe(heure), s);
    ecrire(wsPub, r, 7, nomJour(p.publieeUtc), s);
    ecrire(wsPub, r, 8, libelleMoisDe(p.publieeUtc), s);
    ecrire(wsPub, r, 9, semaineIso(p.publieeUtc).libelle, { ...s, horizontal: 'center' });
    ecrire(wsPub, r, 10, p.format ?? A_COMPLETER, { ...s, couleur: p.format ? COULEUR.texte : COULEUR.discret });
    ecrire(wsPub, r, 11, extrait(p.texte ?? '', 150) || A_COMPLETER, { ...s, retour: true, couleur: p.texte ? COULEUR.texte : COULEUR.discret });
    ecrire(wsPub, r, 12, p.likes ?? libelleManquant(etat), { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsPub, r, 13, p.commentaires ?? libelleManquant(etat), { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsPub, r, 14, p.partages ?? libelleManquant(etat), { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsPub, r, 15, p.vues ?? libelleManquant(etat), { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsPub, r, 16, p.portee ?? libelleManquant(etat), { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsPub, r, 17, tauxAffiche, { ...s, format: '0.00%', horizontal: 'right', gras: p.taux !== null });
    ecrire(wsPub, r, 18, p.baseTaux ?? libelleManquant(etat), { ...s, retour: true, horizontal: 'center' });
    ecrire(wsPub, r, 19, {
      formula: `IF(ISNUMBER(Q${r}),Q${r}/AVERAGE($Q$6:$Q$${derniere}),"${INDISPONIBLE}")`,
      result: indice ?? INDISPONIBLE,
    }, { ...s, format: '0.00"×"', horizontal: 'right' });
    ecrire(wsPub, r, 20, p.abonnesCapture ?? libelleManquant(etat), { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsPub, r, 21, STATUT_CAPTURE[p.statutCapture] ?? p.statutCapture, { ...s, retour: true, horizontal: 'center' });
    const indisponibles = texteIndisponibles(p.indisponibles, etat);
    ecrire(wsPub, r, 22, indisponibles, {
      ...s, retour: true, couleur: p.indisponibles.length > 0 ? COULEUR.terreTexte : COULEUR.texte2,
    });
    ecrire(wsPub, r, 23, p.aPhoto ? 'Oui' : 'Aucune', { ...s, horizontal: 'center', couleur: p.aPhoto ? COULEUR.vertTexte : COULEUR.discret });
    const lienCellule = ecrire(wsPub, r, 24, p.lien ? { text: 'Ouvrir', hyperlink: p.lien, tooltip: p.lien } : A_COMPLETER, {
      ...s, couleur: p.lien ? COULEUR.vert : COULEUR.discret,
    });
    if (p.lien) lienCellule.font = { name: POLICE.corps, size: 10, underline: true, color: { argb: COULEUR.vert } };
  });
  if (nPub > 0) {
    wsPub.autoFilter = { from: { row: 5, column: 1 }, to: { row: derniere, column: 24 } };
    wsPub.addConditionalFormatting({
      ref: `Q6:Q${derniere}`,
      rules: [{
        type: 'colorScale',
        priority: 1,
        cfvo: [{ type: 'min' }, { type: 'max' }],
        color: [{ argb: COULEUR.heatMin }, { argb: COULEUR.heatMax }],
      }],
    });
    wsPub.addConditionalFormatting({
      ref: `L6:L${derniere}`,
      rules: [{
        type: 'colorScale',
        priority: 2,
        cfvo: [{ type: 'min' }, { type: 'max' }],
        color: [{ argb: COULEUR.blanc }, { argb: COULEUR.heatMax }],
      }],
    });
  }

  // ------------------------------------------------------------ Évolution
  // Une ligne par relevé : la suite des mesures de chaque publication, à son âge réel.
  // Classement et comparaisons restent sur la mesure à 36 h, pour comparer des publications au même âge.
  const colonnesEv = [18, 17, 17, 11, 24, 13, 14, 13, 18, 18, 19, 19];
  const nReleves = releves.length;
  const derniereEv = Math.max(6, 5 + nReleves);
  largeurs(wsEv, colonnesEv);
  miseEnPage(wsEv);
  titreFeuille(wsEv, colonnesEv.length, 'Évolution : chaque relevé',
    `${relevesTotal > nReleves ? `Les ${nombreFr(nReleves)} relevés les plus récents sur ${nombreFr(relevesTotal)} (tous dans l’export CSV « Relevés »)` : pluriel(nReleves, 'relevé')} sur ${pluriel(nPub, 'publication')} du ${du} au ${au}${periode.page ? ` · ${periode.page}` : ''} · heure de Madagascar · édité le ${libelleDate(genereLe)} à ${libelleHeure(genereLe)}`);
  entetes(wsEv, 5, [
    'Page', 'Publiée le', 'Relevé le', 'Âge (jours)', 'Origine du relevé', 'J’aime', 'Commentaires', 'Partages',
    'Vues', 'Portée', 'Abonnés au relevé', 'Taux d’engagement (abonnés)',
  ], 42);
  if (nReleves === 0) {
    ecrire(wsEv, 6, 1, 'Aucun relevé sur la période', { italique: true, couleur: COULEUR.discret });
  }
  const libellesOrigine: Record<string, string> = {
    capture_36h: 'Capture à 36 h',
    import: 'Import historique',
    actualisation: 'Actualisation automatique',
    manuelle: 'Actualisation manuelle',
  };
  releves.forEach((v, i) => {
    const r = 6 + i;
    const s = { fond: i % 2 === 1 ? COULEUR.zebre : undefined };
    ecrire(wsEv, r, 1, v.page, s);
    ecrire(wsEv, r, 2, serieDe(v.publieeUtc), { ...s, format: 'dd/mm/yyyy hh:mm', horizontal: 'center' });
    ecrire(wsEv, r, 3, serieDe(v.mesureUtc), { ...s, format: 'dd/mm/yyyy hh:mm', horizontal: 'center' });
    ecrire(wsEv, r, 4, v.ageJours ?? INDISPONIBLE, { ...s, format: '0.0', horizontal: 'right' });
    ecrire(wsEv, r, 5, libellesOrigine[v.origine] ?? v.origine, s);
    ecrire(wsEv, r, 6, v.likes ?? INDISPONIBLE, { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsEv, r, 7, v.commentaires ?? INDISPONIBLE, { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsEv, r, 8, v.partages ?? INDISPONIBLE, { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsEv, r, 9, v.vues ?? INDISPONIBLE, { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsEv, r, 10, v.portee ?? INDISPONIBLE, { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsEv, r, 11, v.abonnesCapture ?? INDISPONIBLE, { ...s, format: '#,##0', horizontal: 'right' });
    ecrire(wsEv, r, 12, v.taux ?? INDISPONIBLE, { ...s, format: '0.00%', horizontal: 'right' });
  });
  wsEv.autoFilter = { from: { row: 5, column: 1 }, to: { row: derniereEv, column: colonnesEv.length } };

  // ------------------------------------------------------------ Tableau de bord
  const colonnesTb = [2, 11, ...Array.from({ length: 12 }, () => 18)];
  largeurs(wsTb, colonnesTb);
  miseEnPage(wsTb);
  const dernierRangTb = 60;
  for (let r = 1; r <= dernierRangTb; r++) {
    for (let c = 1; c <= 15; c++) wsTb.getCell(r, c).fill = remplir(COULEUR.creme);
  }
  // Filet tricolore sur C..N
  wsTb.getRow(1).height = 8;
  for (let c = 3; c <= 14; c++) {
    const argb = c <= 6 ? COULEUR.vert : c <= 10 ? COULEUR.terre : COULEUR.or;
    wsTb.getCell(1, c).fill = remplir(argb);
  }
  wsTb.getRow(2).height = 10;

  const pagesAvecPubli = pages.filter((p) => publications.some((pub) => pub.codePage === p.code)).length;
  const pagesSansPublication = pages.filter((p) => !publications.some((pub) => pub.codePage === p.code)).map((p) => p.nom);
  const sousTitreTb = `${periode.page && pages[0] ? pages[0].nom : 'Toutes les pages'} · du ${du} au ${au} · édité le ${libelleDate(genereLe)} à ${libelleHeure(genereLe)} (heure de Madagascar)`;

  wsTb.getRow(3).height = 46;
  wsTb.getRow(4).height = 24;
  wsTb.mergeCells('C3:N3');
  ecrire(wsTb, 3, 3, 'Pilotage des réseaux', {
    police: POLICE.titre, taille: 28, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true,
  });
  wsTb.mergeCells('C4:N4');
  ecrire(wsTb, 4, 3, sousTitreTb, { taille: 11, couleur: COULEUR.texte2, fond: COULEUR.creme, pasDeBordure: true });
  if (profil && pages.length === 1) {
    const jpg = await miniatureJpeg(profil.contenu, 200);
    if (jpg) {
      const idProfil = wb.addImage({ buffer: versTamponExcel(jpg), extension: 'jpeg' });
      wsTb.addImage(idProfil, { tl: { col: 1.12, row: 2.12 }, ext: { width: 64, height: 64 } });
    }
  }
  wsTb.getRow(5).height = 16;

  // Totaux de la comparaison des pages (ligne de total)
  const premiereLigne = 12;
  const pagesLignes = pages;
  const derniereLignePage = premiereLigne + Math.max(pagesLignes.length, 1) - 1;
  const ligneTotal = derniereLignePage + 1;

  const sumAbonnes = pagesLignes.reduce<number | null>((s, p) => (p.abonnes === null ? s : (s ?? 0) + p.abonnes), null);
  const sumCibles = pagesLignes.reduce((s, p) => s + p.cible, 0);
  const sumCiblesAvecDonnee = pagesLignes.reduce((s, p) => (p.abonnes === null ? s : s + p.cible), 0);
  const progressionGlobale = sumAbonnes !== null && sumCiblesAvecDonnee > 0 ? sumAbonnes / sumCiblesAvecDonnee : null;

  const cartes: { c1: number; c2: number; barre: string; etiquette: string; valeur: ExcelJS.CellValue; format?: string; sous: string }[] = [
    {
      c1: 3, c2: 4, barre: COULEUR.vert, etiquette: 'PAGES SUIVIES',
      valeur: pagesLignes.length === 0 ? 0 : { formula: `COUNTA(C${premiereLigne}:C${derniereLignePage})`, result: pagesLignes.length },
      sous: `${pagesAvecPubli} avec publication${pagesAvecPubli > 1 ? 's' : ''} sur la période`,
    },
    {
      c1: 5, c2: 6, barre: COULEUR.terre, etiquette: 'ABONNÉS',
      valeur: { formula: `IF(COUNT(D${premiereLigne}:D${derniereLignePage})=0,"${INDISPONIBLE}",SUM(D${premiereLigne}:D${derniereLignePage}))`, result: sumAbonnes ?? INDISPONIBLE },
      format: '#,##0',
      sous: `visés : ${fr(sumCibles)}`,
    },
    {
      c1: 7, c2: 8, barre: COULEUR.or, etiquette: 'PUBLICATIONS',
      valeur: { formula: `H${ligneTotal}`, result: nPub },
      format: '#,##0',
      sous: `du ${du} au ${au}`,
    },
    {
      c1: 9, c2: 10, barre: COULEUR.vert, etiquette: 'J’AIME',
      valeur: { formula: `I${ligneTotal}`, result: nPub === 0 ? TIRET : agregatGlobal.likes ?? INDISPONIBLE },
      format: '#,##0',
      sous: `commentaires : ${agregatGlobal.commentaires === null ? INDISPONIBLE : fr(agregatGlobal.commentaires)}`,
    },
    {
      c1: 11, c2: 12, barre: COULEUR.terre, etiquette: 'TAUX MOYEN D’ENGAGEMENT',
      valeur: { formula: `L${ligneTotal}`, result: agregatGlobal.taux ?? INDISPONIBLE },
      format: '0.00%',
      sous: `sur ${pluriel(mesurees.length, 'publication')} mesurée${mesurees.length > 1 ? 's' : ''}`,
    },
    {
      c1: 13, c2: 14, barre: COULEUR.or, etiquette: 'MEILLEURE PUBLICATION',
      valeur: {
        formula: `IF(COUNT(${P.taux})=0,"${INDISPONIBLE}",MAX(${P.taux}))`,
        result: agregatGlobal.tauxMax ?? INDISPONIBLE,
      },
      format: '0.00%',
      sous: meilleure && meilleure.taux !== null
        ? `le ${libelleDate(meilleure.publieeUtc)} à ${libelleHeure(meilleure.publieeUtc)}`
        : 'aucune publication mesurée',
    },
  ];
  wsTb.getRow(6).height = 24;
  wsTb.getRow(7).height = 46;
  wsTb.getRow(8).height = 22;
  for (const carte of cartes) {
    for (let r = 6; r <= 8; r++) {
      for (let c = carte.c1; c <= carte.c2; c++) {
        const cellule = wsTb.getCell(r, c);
        cellule.fill = remplir(COULEUR.blanc);
        const bordures: Partial<ExcelJS.Borders> = {};
        if (r === 6) bordures.top = { style: 'thick', color: { argb: carte.barre } };
        if (c === carte.c1) bordures.left = { style: 'thick', color: { argb: COULEUR.creme } };
        if (c === carte.c2) bordures.right = { style: 'thick', color: { argb: COULEUR.creme } };
        cellule.border = bordures;
      }
    }
    wsTb.mergeCells(6, carte.c1, 6, carte.c2);
    wsTb.mergeCells(7, carte.c1, 7, carte.c2);
    wsTb.mergeCells(8, carte.c1, 8, carte.c2);
    ecrire(wsTb, 6, carte.c1, carte.etiquette, { taille: 9, gras: true, couleur: COULEUR.discret, fond: COULEUR.blanc, pasDeBordure: true, horizontal: 'center' });
    ecrire(wsTb, 7, carte.c1, carte.valeur, {
      format: carte.format, taille: 26, gras: true, police: POLICE.titre, couleur: COULEUR.vertFonce,
      fond: COULEUR.blanc, horizontal: 'center', pasDeBordure: true,
    });
    ecrire(wsTb, 8, carte.c1, carte.sous, { taille: 10, couleur: COULEUR.texte2, fond: COULEUR.blanc, horizontal: 'center', pasDeBordure: true });
  }
  // Titre de la section
  wsTb.getRow(10).height = 30;
  wsTb.mergeCells('C10:N10');
  ecrire(wsTb, 10, 3, 'Comparaison des pages', { police: POLICE.titre, taille: 16, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });

  // En-têtes des colonnes C..N (la colonne B reste réservée à la photo de la page)
  const titresTableau = ['Page', 'Abonnés', 'Cible', 'Progression', 'Statut', 'Publications', 'J’aime', 'Commentaires', 'Partages', 'Taux moyen', 'Score /100', 'Dernière publication'];
  wsTb.getRow(11).height = 38;
  titresTableau.forEach((titre, i) => {
    const cellule = wsTb.getCell(11, 3 + i);
    cellule.value = titre;
    cellule.font = { name: POLICE.corps, size: 10, bold: true, color: { argb: COULEUR.blanc } };
    cellule.fill = remplir(COULEUR.vertFonce);
    cellule.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cellule.border = { bottom: { style: 'medium', color: { argb: COULEUR.or } } };
  });

  const dernierePublicationParPage = pagesLignes.map((page) => {
    const pubs = publications.filter((p) => p.codePage === page.code);
    return { page, pubs, agg: agreger(pubs), dernier: pubs[pubs.length - 1]?.publieeUtc ?? null };
  });

  if (pagesLignes.length === 0) {
    ecrire(wsTb, premiereLigne, 3, 'Aucune page sur cette sélection', { italique: true, couleur: COULEUR.discret, fond: COULEUR.blanc });
  }
  dernierePublicationParPage.forEach(({ page, agg, dernier }, i) => {
    const r = premiereLigne + i;
    wsTb.getRow(r).height = 32;
    const fond = COULEUR.blanc;
    const etatCap = capParCode.get(page.code);
    const styleCap = etatCap ? (ETAT_CAP[etatCap.verdict] ?? ETAT_CAP.a_completer) : null;
    const statutLibelle = styleCap ? styleCap.libelle : (STATUT_OBJECTIF[page.statutObjectif] ?? A_COMPLETER);
    const couleurStatut = styleCap ? { fond: styleCap.fond, texte: styleCap.texte } : {
      en_avance: { fond: COULEUR.vertClair, texte: COULEUR.vertTexte },
      dans_les_temps: { fond: COULEUR.orClair, texte: COULEUR.orTexte },
      en_retard: { fond: COULEUR.terreClair, texte: COULEUR.terreTexte },
      a_completer: { fond: COULEUR.grisClair, texte: COULEUR.discret },
    }[page.statutObjectif];
    ecrire(wsTb, r, 3, page.nom, { fond, gras: true, taille: 11, couleur: COULEUR.vertFonce, retour: true });
    ecrire(wsTb, r, 4, page.abonnes ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsTb, r, 5, page.cible, { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsTb, r, 6, {
      formula: `IF(AND(ISNUMBER(D${r}),E${r}>0),D${r}/E${r},"${INDISPONIBLE}")`,
      result: page.progression === null ? INDISPONIBLE : page.progression / 100,
    }, { fond, format: '0.0%', horizontal: 'center', gras: true });
    ecrire(wsTb, r, 7, statutLibelle, {
      fond: couleurStatut?.fond ?? COULEUR.grisClair, couleur: couleurStatut?.texte ?? COULEUR.discret,
      gras: true, horizontal: 'center',
    });
    ecrire(wsTb, r, 8, {
      formula: `COUNTIFS(${P.page},$C${r})`,
      result: agg.n,
    }, { fond, format: '#,##0', horizontal: 'center' });
    const formuleSomme = (col: string) => `IF(H${r}=0,"${TIRET}",IF(COUNTIFS(${P.page},$C${r},${col},">=0")=0,"${INDISPONIBLE}",SUMIFS(${col},${P.page},$C${r})))`;
    ecrire(wsTb, r, 9, { formula: formuleSomme(P.likes), result: valeurAgregat(agg.n, agg.likes) }, { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsTb, r, 10, { formula: formuleSomme(P.commentaires), result: valeurAgregat(agg.n, agg.commentaires) }, { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsTb, r, 11, { formula: formuleSomme(P.partages), result: valeurAgregat(agg.n, agg.partages) }, { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsTb, r, 12, {
      formula: `IF(H${r}=0,"${TIRET}",IF(COUNTIFS(${P.page},$C${r},${P.taux},">=0")=0,"${INDISPONIBLE}",AVERAGEIFS(${P.taux},${P.page},$C${r},${P.taux},">=0")))`,
      result: valeurAgregat(agg.n, agg.taux),
    }, { fond, format: '0.00%', horizontal: 'right', gras: true });
    const scoreCellule = ecrire(wsTb, r, 13, page.score ?? INDISPONIBLE, { fond, format: '0', horizontal: 'center', gras: true });
    if (page.scorePartiel && page.score !== null) {
      scoreCellule.note = 'Score partiel : une composante (portée moyenne) est indisponible. Il est recalculé sur les composantes disponibles.';
    }
    ecrire(wsTb, r, 14, dernier ? Math.floor(serieDe(dernier)) : TIRET, {
      fond, format: 'dd/mm/yyyy', horizontal: 'center', couleur: dernier ? COULEUR.texte : COULEUR.discret,
    });
  });
  if (pagesLignes.length > 0) {
    wsTb.addConditionalFormatting({
      ref: `F${premiereLigne}:F${derniereLignePage}`,
      rules: [{
        type: 'colorScale',
        priority: 3,
        cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }],
        color: [{ argb: COULEUR.blanc }, { argb: COULEUR.heatMax }],
      }],
    });
  }

  // Ligne de total
  wsTb.getRow(ligneTotal).height = 28;
  const ligneTotalStyle = { fond: COULEUR.vertClair, gras: true, couleur: COULEUR.vertFonce };
  const finPages = derniereLignePage;
  const debutPages = premiereLigne;
  ecrire(wsTb, ligneTotal, 3, 'Total', { ...ligneTotalStyle, taille: 11 });
  ecrire(wsTb, ligneTotal, 4, {
    formula: `IF(COUNT(D${debutPages}:D${finPages})=0,"${INDISPONIBLE}",SUM(D${debutPages}:D${finPages}))`,
    result: sumAbonnes ?? INDISPONIBLE,
  }, { ...ligneTotalStyle, format: '#,##0', horizontal: 'right' });
  ecrire(wsTb, ligneTotal, 5, { formula: `SUM(E${debutPages}:E${finPages})`, result: sumCibles }, { ...ligneTotalStyle, format: '#,##0', horizontal: 'right' });
  ecrire(wsTb, ligneTotal, 6, {
    formula: `IF(COUNTIFS(D${debutPages}:D${finPages},">=0")=0,"${INDISPONIBLE}",SUMIFS(D${debutPages}:D${finPages},D${debutPages}:D${finPages},">=0")/SUMIFS(E${debutPages}:E${finPages},D${debutPages}:D${finPages},">=0"))`,
    result: progressionGlobale ?? INDISPONIBLE,
  }, { ...ligneTotalStyle, format: '0.0%', horizontal: 'center' });
  ecrire(wsTb, ligneTotal, 7, '', { ...ligneTotalStyle });
  ecrire(wsTb, ligneTotal, 8, { formula: `SUM(H${debutPages}:H${finPages})`, result: nPub }, { ...ligneTotalStyle, format: '#,##0', horizontal: 'center' });
  const formuleTotal = (col: string) => `IF(H${ligneTotal}=0,"${TIRET}",IF(COUNT(${col}${debutPages}:${col}${finPages})=0,"${INDISPONIBLE}",SUM(${col}${debutPages}:${col}${finPages})))`;
  ecrire(wsTb, ligneTotal, 9, { formula: formuleTotal('I'), result: nPub === 0 ? TIRET : agregatGlobal.likes ?? INDISPONIBLE }, { ...ligneTotalStyle, format: '#,##0', horizontal: 'right' });
  ecrire(wsTb, ligneTotal, 10, { formula: formuleTotal('J'), result: nPub === 0 ? TIRET : agregatGlobal.commentaires ?? INDISPONIBLE }, { ...ligneTotalStyle, format: '#,##0', horizontal: 'right' });
  ecrire(wsTb, ligneTotal, 11, { formula: formuleTotal('K'), result: nPub === 0 ? TIRET : agregatGlobal.partages ?? INDISPONIBLE }, { ...ligneTotalStyle, format: '#,##0', horizontal: 'right' });
  ecrire(wsTb, ligneTotal, 12, {
    formula: `IF(COUNT(${P.taux})=0,"${INDISPONIBLE}",AVERAGE(${P.taux}))`,
    result: agregatGlobal.taux ?? INDISPONIBLE,
  }, { ...ligneTotalStyle, format: '0.00%', horizontal: 'right' });
  ecrire(wsTb, ligneTotal, 13, '', { ...ligneTotalStyle });
  ecrire(wsTb, ligneTotal, 14, '', { ...ligneTotalStyle });

  // Points clés : phrases générées à partir des chiffres
  const lignesCles: string[] = [];
  if (nPub === 0) {
    lignesCles.push('Aucune publication sur la période choisie.');
  }
  for (const page of pagesLignes) {
    const etatCap = capParCode.get(page.code);
    const statut = etatCap ? (ETAT_CAP[etatCap.verdict]?.libelle ?? A_COMPLETER) : (STATUT_OBJECTIF[page.statutObjectif] ?? A_COMPLETER);
    const abonnesTexte = page.abonnes === null ? INDISPONIBLE : `${fr(page.abonnes)} abonnés`;
    const progressionTexte = page.progression === null ? '' : ` (${fr(page.progression, 1)} %)`;
    lignesCles.push(`${page.nom} : ${abonnesTexte} sur ${fr(page.cible)} visés${progressionTexte}. Statut : ${statut}.`);
  }
  if (mesurees.length > 0 && agregatGlobal.taux !== null) {
    lignesCles.push(`Taux moyen d’engagement : ${pourcent(agregatGlobal.taux)} sur ${pluriel(mesurees.length, 'publication')} mesurée${mesurees.length > 1 ? 's' : ''}.`);
  }
  if (meilleure && meilleure.taux !== null) {
    const texte = meilleure.texte ? ` — « ${extrait(meilleure.texte)} »` : '';
    lignesCles.push(`Publication la plus forte : ${pourcent(meilleure.taux)} le ${libelleDate(meilleure.publieeUtc)} à ${libelleHeure(meilleure.publieeUtc)} (format : ${meilleure.format ?? A_COMPLETER})${texte}.`);
  }
  const parFormat = meilleurGroupe(publications, (p) => p.format, 3);
  if (parFormat) lignesCles.push(`Format le plus efficace : ${parFormat.cle} (taux moyen ${pourcent(parFormat.agg.taux ?? 0)}, ${pluriel(parFormat.agg.n, 'publication')}).`);
  const parJour = meilleurGroupe(publications, (p) => nomJour(p.publieeUtc), 3);
  if (parJour) lignesCles.push(`Jour le plus efficace : ${parJour.cle} (taux moyen ${pourcent(parJour.agg.taux ?? 0)}, ${pluriel(parJour.agg.n, 'publication')}).`);
  const parHeure = meilleurGroupe(publications, (p) => `${heureDe(p.publieeUtc)} h`, 3);
  if (parHeure) lignesCles.push(`Heure la plus efficace : ${parHeure.cle} (taux moyen ${pourcent(parHeure.agg.taux ?? 0)}, ${pluriel(parHeure.agg.n, 'publication')}).`);
  const enAttente = publications.filter((p) => EN_ATTENTE.has(p.statutCapture)).length;
  if (enAttente > 0) lignesCles.push(`${pluriel(enAttente, 'publication')} en attente de mesure : la collecte les complétera.`);
  const alertesOuvertes = alertes.filter((a) => a.statut === 'ouverte').length;
  lignesCles.push(alertesOuvertes > 0
    ? `${pluriel(alertesOuvertes, 'alerte')} ouverte${alertesOuvertes > 1 ? 's' : ''} : voir l’onglet Alertes.`
    : 'Aucune alerte ouverte.');
  if (pagesSansPublication.length > 0) {
    lignesCles.push(`Sans publication sur la période : ${pagesSansPublication.join(', ')}.`);
  }

  const sectionCles = ligneTotal + 2;
  wsTb.getRow(sectionCles).height = 30;
  wsTb.mergeCells(`C${sectionCles}:N${sectionCles}`);
  ecrire(wsTb, sectionCles, 3, 'Points clés', { police: POLICE.titre, taille: 16, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });
  lignesCles.forEach((texte, i) => {
    const r = sectionCles + 1 + i;
    wsTb.getRow(r).height = 21;
    wsTb.mergeCells(`C${r}:N${r}`);
    ecrire(wsTb, r, 3, `•  ${texte}`, { taille: 11, couleur: COULEUR.texte, fond: COULEUR.creme, pasDeBordure: true });
  });

  // Graphiques
  const sectionGraphes = sectionCles + lignesCles.length + 2;
  wsTb.getRow(sectionGraphes).height = 30;
  wsTb.mergeCells(`C${sectionGraphes}:N${sectionGraphes}`);
  ecrire(wsTb, sectionGraphes, 3, 'Évolution et régularité', { police: POLICE.titre, taille: 16, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });

  const semaines = semainesDe(debut, fin);
  const parSemaine = new Map<string, PublicationExport[]>();
  for (const p of publications) {
    const cle = semaineIso(p.publieeUtc).libelle;
    parSemaine.set(cle, [...(parSemaine.get(cle) ?? []), p]);
  }
  const lignesSemaines = semaines.map((s) => {
    const pubs = parSemaine.get(s.libelle) ?? [];
    return { ...s, agg: agreger(pubs), pubs, lundi: new Date(s.lundiNaif) };
  });
  const graphiqueSemaines: SemaineGraphique[] = lignesSemaines.map((s) => ({
    libelle: s.libelle.replace(/^\d{4}-/, ''),
    dateDebut: `${deux(s.lundi.getUTCDate())}/${deux(s.lundi.getUTCMonth() + 1)}`,
    taux: s.agg.taux,
  }));
  const moyenneSemaines = agregatGlobal.taux;

  const seriesGraphe = abonnes.map((serie) => ({
    nom: serie.nom,
    points: serie.points.map((p) => ({ date: p.date, valeur: p.abonnes })),
  }));
  const pngAbonnes = await versPng(graphiqueAbonnes(seriesGraphe));
  const pngEngagement = await versPng(graphiqueEngagementHebdo(
    graphiqueSemaines,
    moyenneSemaines,
  ));
  const ligneGraphes = sectionGraphes + 1;
  if (pngAbonnes) {
    const id = wb.addImage({ buffer: versTamponExcel(pngAbonnes), extension: 'png' });
    wsTb.addImage(id, { tl: { col: 2.05, row: ligneGraphes - 1 + 0.1 }, ext: { width: 760, height: 354 } });
  }
  if (pngEngagement) {
    const id = wb.addImage({ buffer: versTamponExcel(pngEngagement), extension: 'png' });
    wsTb.addImage(id, { tl: { col: 8.05, row: ligneGraphes - 1 + 0.1 }, ext: { width: 760, height: 354 } });
  }

  // ------------------------------------------------------------ Classement
  largeurs(wsCl, [7, 20, 22, 18, 14, 13, 11, 13, 11, 70, 18, 24, 18, 18]);
  miseEnPage(wsCl);
  titreFeuille(wsCl, 14, 'Classement : les publications qui ont le plus marché',
    classement.length === 0
      ? 'Aucune publication mesurée sur la période.'
      : `Triées par taux d’engagement, puis par J’aime, puis par date. ${classement.length} sur ${pluriel(mesurees.length, 'publication')} mesurée${mesurees.length > 1 ? 's' : ''}.`);
  entetes(wsCl, 4, [
    'Rang', 'Photo', 'Page', 'Date et heure', 'Format', 'Taux d’engagement', 'J’aime', 'Commentaires', 'Partages',
    'Pourquoi ça a marché', 'Ton (détecté)', 'Appel à l’action (détecté)', 'Sujet', 'Publication',
  ], 36);
  const moyennePourClassement = agregatGlobal.taux;
  for (const [i, p] of classement.entries()) {
    const r = 5 + i;
    wsCl.getRow(r).height = 90;
    const fond = i % 2 === 1 ? COULEUR.zebre : COULEUR.blanc;
    const rang = i + 1;
    const couleurRang = rang === 1 ? COULEUR.or : rang === 2 ? COULEUR.vert : rang === 3 ? COULEUR.terre : undefined;
    ecrire(wsCl, r, 1, rang, {
      fond: couleurRang ?? fond, horizontal: 'center', gras: true, taille: 14, police: POLICE.titre,
      couleur: couleurRang ? COULEUR.blanc : COULEUR.vertFonce,
    });
    const media = miniatures.get(p.id);
    if (media) {
      const jpg = await miniatureJpeg(media.contenu, 240);
      if (jpg) {
        const idImage = wb.addImage({ buffer: versTamponExcel(jpg), extension: 'jpeg' });
        wsCl.addImage(idImage, { tl: { col: 1.1, row: r - 1 + 0.08 }, ext: { width: 112, height: 112 } });
        ecrire(wsCl, r, 2, '', { fond });
      } else {
        ecrire(wsCl, r, 2, 'Photo indisponible', { fond, couleur: COULEUR.discret, horizontal: 'center', italique: true });
      }
    } else {
      ecrire(wsCl, r, 2, p.aPhoto ? 'Dans l’application' : 'Aucune photo', { fond, couleur: COULEUR.discret, horizontal: 'center', italique: true, retour: true });
    }
    const pourquoi: string[] = [];
    if (p.taux !== null && moyennePourClassement !== null && moyennePourClassement > 0) {
      pourquoi.push(`Taux de ${pourcent(p.taux)}, soit ${fr(p.taux / moyennePourClassement, 1)} fois la moyenne de la période (${pourcent(moyennePourClassement)}).`);
    }
    pourquoi.push(`Publiée un ${nomJour(p.publieeUtc)} à ${libelleHeure(p.publieeUtc)} (${creneauDe(heureDe(p.publieeUtc)).toLowerCase()}).`);
    pourquoi.push(`Format : ${p.format ?? A_COMPLETER}.`);
    if (p.likes !== null) {
      const details = [`${fr(p.likes)} J’aime`];
      if (p.commentaires !== null) details.push(`${fr(p.commentaires)} commentaire${p.commentaires > 1 ? 's' : ''}`);
      if (p.partages !== null) details.push(`${fr(p.partages)} partage${p.partages > 1 ? 's' : ''}`);
      pourquoi.push(`${details.join(', ')}.`);
    }
    const ton = !p.texte ? A_COMPLETER : p.texte.includes('?') ? 'Question' : p.texte.includes('!') ? 'Enthousiaste' : 'Informatif';
    const appel = !p.texte ? A_COMPLETER : (APPELS.find(([re]) => re.test(p.texte ?? ''))?.[1] ?? 'Aucun appel détecté');
    ecrire(wsCl, r, 3, p.page, { fond, gras: true, couleur: COULEUR.vertFonce, retour: true });
    ecrire(wsCl, r, 4, serieDe(p.publieeUtc), {
      fond, format: 'dd/mm/yyyy hh:mm', horizontal: 'center',
    });
    ecrire(wsCl, r, 5, p.format ?? A_COMPLETER, { fond, horizontal: 'center' });
    ecrire(wsCl, r, 6, p.taux ?? INDISPONIBLE, { fond, format: '0.00%', horizontal: 'center', gras: true, taille: 12, couleur: COULEUR.terreTexte });
    ecrire(wsCl, r, 7, p.likes ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'center' });
    ecrire(wsCl, r, 8, p.commentaires ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'center' });
    ecrire(wsCl, r, 9, p.partages ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'center' });
    ecrire(wsCl, r, 10, pourquoi.join(' '), { fond, retour: true, taille: 10 });
    ecrire(wsCl, r, 11, ton, { fond, horizontal: 'center' });
    ecrire(wsCl, r, 12, appel, { fond, horizontal: 'center', retour: true });
    ecrire(wsCl, r, 13, A_COMPLETER, { fond, couleur: COULEUR.discret, italique: true, horizontal: 'center' });
    const lien = ecrire(wsCl, r, 14, p.lien ? { text: 'Ouvrir la publication', hyperlink: p.lien, tooltip: p.lien } : A_COMPLETER, {
      fond, couleur: p.lien ? COULEUR.vert : COULEUR.discret, horizontal: 'center', retour: true,
    });
    if (p.lien) lien.font = { name: POLICE.corps, size: 10, underline: true, color: { argb: COULEUR.vert } };
  }
  if (classement.length === 0) {
    ecrire(wsCl, 5, 1, 'Donnée indisponible : aucune publication mesurée sur la période.', { italique: true, couleur: COULEUR.discret, pasDeBordure: true });
  }

  // ------------------------------------------------------------ Semaines
  largeurs(wsSe, [16, 13, 13, 14, 13, 15, 13, 21, 21, 22]);
  miseEnPage(wsSe);
  titreFeuille(wsSe, 10, 'Semaines', 'Semaines ISO, du lundi au dimanche (heure de Madagascar). « — » : aucune publication cette semaine-là.');
  entetes(wsSe, 4, ['Semaine', 'Du', 'Au', 'Publications', 'J’aime', 'Commentaires', 'Partages', 'Taux moyen', 'Meilleur taux', 'Abonnés (fin de semaine)'], 36);
  lignesSemaines.forEach((s, i) => {
    const r = 5 + i;
    const fond = i % 2 === 1 ? COULEUR.zebre : undefined;
    const dateDebut = s.lundiNaif / JOUR + EPOQUE_EXCEL;
    const abonnesFin = abonnesA(abonnes, s.lundiNaif + 7 * JOUR);
    ecrire(wsSe, r, 1, s.libelle, { fond, gras: true, couleur: COULEUR.vertFonce });
    ecrire(wsSe, r, 2, dateDebut, { fond, format: 'dd/mm/yyyy', horizontal: 'center' });
    ecrire(wsSe, r, 3, dateDebut + 6, { fond, format: 'dd/mm/yyyy', horizontal: 'center' });
    ecrire(wsSe, r, 4, { formula: `COUNTIFS(${P.semaine},$A${r})`, result: s.agg.n }, { fond, format: '#,##0', horizontal: 'center' });
    const sommeSe = (col: string, valeur: number | null) => ({
      formula: `IF(D${r}=0,"${TIRET}",IF(COUNTIFS(${P.semaine},$A${r},${col},">=0")=0,"${INDISPONIBLE}",SUMIFS(${col},${P.semaine},$A${r})))`,
      result: valeurAgregat(s.agg.n, valeur),
    });
    ecrire(wsSe, r, 5, sommeSe(P.likes, s.agg.likes), { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsSe, r, 6, sommeSe(P.commentaires, s.agg.commentaires), { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsSe, r, 7, sommeSe(P.partages, s.agg.partages), { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsSe, r, 8, {
      formula: `IF(D${r}=0,"${TIRET}",IF(COUNTIFS(${P.semaine},$A${r},${P.taux},">=0")=0,"${INDISPONIBLE}",AVERAGEIFS(${P.taux},${P.semaine},$A${r},${P.taux},">=0")))`,
      result: valeurAgregat(s.agg.n, s.agg.taux),
    }, { fond, format: '0.00%', horizontal: 'right', gras: true });
    ecrire(wsSe, r, 9, valeurAgregat(s.agg.n, s.agg.tauxMax), { fond, format: '0.00%', horizontal: 'right' });
    ecrire(wsSe, r, 10, abonnesFin ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'right' });
  });
  if (lignesSemaines.length > 0) {
    const fin = 4 + lignesSemaines.length;
    const tot = fin + 1;
    wsSe.getRow(tot).height = 24;
    const styleTot = { fond: COULEUR.vertClair, gras: true, couleur: COULEUR.vertFonce };
    ecrire(wsSe, tot, 1, 'Total de la période', styleTot);
    ecrire(wsSe, tot, 2, '', styleTot);
    ecrire(wsSe, tot, 3, '', styleTot);
    ecrire(wsSe, tot, 4, { formula: `SUM(D5:D${fin})`, result: nPub }, { ...styleTot, format: '#,##0', horizontal: 'center' });
    ecrire(wsSe, tot, 5, { formula: `IF(COUNT(E5:E${fin})=0,"${INDISPONIBLE}",SUM(E5:E${fin}))`, result: agregatGlobal.likes ?? INDISPONIBLE }, { ...styleTot, format: '#,##0', horizontal: 'right' });
    ecrire(wsSe, tot, 6, { formula: `IF(COUNT(F5:F${fin})=0,"${INDISPONIBLE}",SUM(F5:F${fin}))`, result: agregatGlobal.commentaires ?? INDISPONIBLE }, { ...styleTot, format: '#,##0', horizontal: 'right' });
    ecrire(wsSe, tot, 7, { formula: `IF(COUNT(G5:G${fin})=0,"${INDISPONIBLE}",SUM(G5:G${fin}))`, result: agregatGlobal.partages ?? INDISPONIBLE }, { ...styleTot, format: '#,##0', horizontal: 'right' });
    ecrire(wsSe, tot, 8, { formula: `IF(COUNT(${P.taux})=0,"${INDISPONIBLE}",AVERAGE(${P.taux}))`, result: agregatGlobal.taux ?? INDISPONIBLE }, { ...styleTot, format: '0.00%', horizontal: 'right' });
    ecrire(wsSe, tot, 9, { formula: `IF(COUNT(${P.taux})=0,"${INDISPONIBLE}",MAX(${P.taux}))`, result: agregatGlobal.tauxMax ?? INDISPONIBLE }, { ...styleTot, format: '0.00%', horizontal: 'right' });
    ecrire(wsSe, tot, 10, '', styleTot);
    wsSe.addConditionalFormatting({
      ref: `H5:H${fin}`,
      rules: [{ type: 'colorScale', priority: 1, cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: COULEUR.heatMin }, { argb: COULEUR.heatMax }] }],
    });
  }

  // ------------------------------------------------------------ Mois
  largeurs(wsMo, [22, 13, 13, 14, 13, 15, 14, 22]);
  miseEnPage(wsMo);
  titreFeuille(wsMo, 8, 'Mois', 'Bilan mensuel. L’abonnement de fin de mois est le dernier relevé connu de chaque page, sommé.');
  entetes(wsMo, 4, ['Mois', 'Publications', 'J’aime', 'Commentaires', 'Partages', 'Taux moyen', 'Meilleur taux', 'Abonnés (fin de mois)'], 36);
  const mois = moisDe(debut, fin).map((m) => ({ ...m, agg: agreger(publications.filter((p) => libelleMoisDe(p.publieeUtc) === m.libelle)) }));
  mois.forEach((m, i) => {
    const r = 5 + i;
    const fond = i % 2 === 1 ? COULEUR.zebre : undefined;
    ecrire(wsMo, r, 1, m.libelle, { fond, gras: true, couleur: COULEUR.vertFonce });
    ecrire(wsMo, r, 2, { formula: `COUNTIFS(${P.mois},$A${r})`, result: m.agg.n }, { fond, format: '#,##0', horizontal: 'center' });
    const sommeMo = (col: string, valeur: number | null) => ({
      formula: `IF(B${r}=0,"${TIRET}",IF(COUNTIFS(${P.mois},$A${r},${col},">=0")=0,"${INDISPONIBLE}",SUMIFS(${col},${P.mois},$A${r})))`,
      result: valeurAgregat(m.agg.n, valeur),
    });
    ecrire(wsMo, r, 3, sommeMo(P.likes, m.agg.likes), { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsMo, r, 4, sommeMo(P.commentaires, m.agg.commentaires), { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsMo, r, 5, sommeMo(P.partages, m.agg.partages), { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsMo, r, 6, {
      formula: `IF(B${r}=0,"${TIRET}",IF(COUNTIFS(${P.mois},$A${r},${P.taux},">=0")=0,"${INDISPONIBLE}",AVERAGEIFS(${P.taux},${P.mois},$A${r},${P.taux},">=0")))`,
      result: valeurAgregat(m.agg.n, m.agg.taux),
    }, { fond, format: '0.00%', horizontal: 'right', gras: true });
    ecrire(wsMo, r, 7, valeurAgregat(m.agg.n, m.agg.tauxMax), { fond, format: '0.00%', horizontal: 'right' });
    ecrire(wsMo, r, 8, abonnesA(abonnes, m.finNaif) ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'right' });
  });
  if (mois.length > 0) {
    const fin = 4 + mois.length;
    const tot = fin + 1;
    const styleTot = { fond: COULEUR.vertClair, gras: true, couleur: COULEUR.vertFonce };
    wsMo.getRow(tot).height = 24;
    ecrire(wsMo, tot, 1, 'Total de la période', styleTot);
    ecrire(wsMo, tot, 2, { formula: `SUM(B5:B${fin})`, result: nPub }, { ...styleTot, format: '#,##0', horizontal: 'center' });
    ecrire(wsMo, tot, 3, { formula: `IF(COUNT(C5:C${fin})=0,"${INDISPONIBLE}",SUM(C5:C${fin}))`, result: agregatGlobal.likes ?? INDISPONIBLE }, { ...styleTot, format: '#,##0', horizontal: 'right' });
    ecrire(wsMo, tot, 4, { formula: `IF(COUNT(D5:D${fin})=0,"${INDISPONIBLE}",SUM(D5:D${fin}))`, result: agregatGlobal.commentaires ?? INDISPONIBLE }, { ...styleTot, format: '#,##0', horizontal: 'right' });
    ecrire(wsMo, tot, 5, { formula: `IF(COUNT(E5:E${fin})=0,"${INDISPONIBLE}",SUM(E5:E${fin}))`, result: agregatGlobal.partages ?? INDISPONIBLE }, { ...styleTot, format: '#,##0', horizontal: 'right' });
    ecrire(wsMo, tot, 6, { formula: `IF(COUNT(${P.taux})=0,"${INDISPONIBLE}",AVERAGE(${P.taux}))`, result: agregatGlobal.taux ?? INDISPONIBLE }, { ...styleTot, format: '0.00%', horizontal: 'right' });
    ecrire(wsMo, tot, 7, { formula: `IF(COUNT(${P.taux})=0,"${INDISPONIBLE}",MAX(${P.taux}))`, result: agregatGlobal.tauxMax ?? INDISPONIBLE }, { ...styleTot, format: '0.00%', horizontal: 'right' });
    ecrire(wsMo, tot, 8, '', styleTot);
  }

  // ------------------------------------------------------------ Jours et heures
  largeurs(wsJh, [16, ...Array.from({ length: 24 }, () => 9)]);
  miseEnPage(wsJh);
  titreFeuille(wsJh, 25, 'Jours et heures', 'Repères pour planifier : taux moyen et nombre de publications selon le jour et l’heure (heure de Madagascar).');
  const matrice: PublicationExport[][][] = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => []));
  for (const p of publications) {
    const j = (naif(p.publieeUtc).getUTCDay() + 6) % 7;
    matrice[j]?.[heureDe(p.publieeUtc)]?.push(p);
  }
  const JOURS_NOMS = JOURS;
  const ligneSectionTaux = 4;
  wsJh.mergeCells(`A${ligneSectionTaux}:Y${ligneSectionTaux}`);
  ecrire(wsJh, ligneSectionTaux, 1, 'Taux moyen d’engagement, par jour et par heure', { police: POLICE.titre, taille: 14, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });
  const enteteHeures = (ligne: number) => {
    ecrire(wsJh, ligne, 1, 'Jour', { fond: COULEUR.vertFonce, couleur: COULEUR.blanc, gras: true, horizontal: 'center' });
    for (let h = 0; h < 24; h++) {
      ecrire(wsJh, ligne, h + 2, h, { fond: COULEUR.vertFonce, couleur: COULEUR.blanc, gras: true, horizontal: 'center', format: '0"h"' });
    }
  };
  enteteHeures(5);
  JOURS_NOMS.forEach((jour, j) => {
    const r = 6 + j;
    ecrire(wsJh, r, 1, jour, { gras: true, couleur: COULEUR.vertFonce });
    for (let h = 0; h < 24; h++) {
      const colonne = h + 2;
      const L = lettre(colonne);
      const agg = agreger(matrice[j]?.[h] ?? []);
      ecrire(wsJh, r, colonne, {
        formula: `IF(COUNTIFS(${P.jour},$A${r},${P.heure},${L}$5)=0,"${TIRET}",IF(COUNTIFS(${P.jour},$A${r},${P.heure},${L}$5,${P.taux},">=0")=0,"${INDISPONIBLE}",AVERAGEIFS(${P.taux},${P.jour},$A${r},${P.heure},${L}$5,${P.taux},">=0")))`,
        result: valeurAgregat(agg.n, agg.taux),
      }, { format: '0.0%', horizontal: 'center', taille: 9, reduire: true });
    }
  });
  wsJh.getRow(5).height = 22;
  if (nPub > 0) {
    wsJh.addConditionalFormatting({
      ref: 'B6:Y12',
      rules: [{ type: 'colorScale', priority: 1, cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: COULEUR.heatMin }, { argb: COULEUR.heatMax }] }],
    });
  }

  const ligneSectionNombre = 14;
  wsJh.mergeCells(`A${ligneSectionNombre}:Y${ligneSectionNombre}`);
  ecrire(wsJh, ligneSectionNombre, 1, 'Nombre de publications, par jour et par heure', { police: POLICE.titre, taille: 14, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });
  enteteHeures(15);
  JOURS_NOMS.forEach((jour, j) => {
    const r = 16 + j;
    ecrire(wsJh, r, 1, jour, { gras: true, couleur: COULEUR.vertFonce });
    for (let h = 0; h < 24; h++) {
      const colonne = h + 2;
      const L = lettre(colonne);
      const n = matrice[j]?.[h]?.length ?? 0;
      ecrire(wsJh, r, colonne, {
        formula: `COUNTIFS(${P.jour},$A${r},${P.heure},${L}$15)`,
        result: n,
      }, { format: '0;-0;"·"', horizontal: 'center', taille: 9 });
    }
  });
  if (nPub > 0) {
    wsJh.addConditionalFormatting({
      ref: 'B16:Y22',
      rules: [{ type: 'colorScale', priority: 2, cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: 'FFFFFFFF' }, { argb: COULEUR.heatMax }] }],
    });
  }

  // Par jour et par créneau
  const ligneSectionJours = 24;
  wsJh.mergeCells(`A${ligneSectionJours}:C${ligneSectionJours}`);
  ecrire(wsJh, ligneSectionJours, 1, 'Par jour', { police: POLICE.titre, taille: 14, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });
  wsJh.mergeCells(`E${ligneSectionJours}:G${ligneSectionJours}`);
  ecrire(wsJh, ligneSectionJours, 5, 'Par créneau', { police: POLICE.titre, taille: 14, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });
  const enteteResume = (ligne: number, a: string, b: string, c: string, colA: number) => {
    [a, b, c].forEach((t, i) => ecrire(wsJh, ligne, colA + i, t, { fond: COULEUR.vertFonce, couleur: COULEUR.blanc, gras: true, horizontal: 'center', retour: true }));
  };
  enteteResume(25, 'Jour', 'Nombre', 'Taux moyen', 1);
  enteteResume(25, 'Créneau', 'Nombre', 'Taux moyen', 5);
  JOURS_NOMS.forEach((jour, j) => {
    const r = 26 + j;
    const pubs = publications.filter((p) => nomJour(p.publieeUtc) === jour);
    const agg = agreger(pubs);
    ecrire(wsJh, r, 1, jour, { gras: true, couleur: COULEUR.vertFonce });
    ecrire(wsJh, r, 2, { formula: `COUNTIFS(${P.jour},$A${r})`, result: agg.n }, { format: '#,##0', horizontal: 'center' });
    ecrire(wsJh, r, 3, {
      formula: `IF(B${r}=0,"${TIRET}",IF(COUNTIFS(${P.jour},$A${r},${P.taux},">=0")=0,"${INDISPONIBLE}",AVERAGEIFS(${P.taux},${P.jour},$A${r},${P.taux},">=0")))`,
      result: valeurAgregat(agg.n, agg.taux),
    }, { format: '0.00%', horizontal: 'center', gras: true });
  });
  CRENEAUX.forEach((creneau, i) => {
    const r = 26 + i;
    const pubs = publications.filter((p) => creneauDe(heureDe(p.publieeUtc)) === creneau);
    const agg = agreger(pubs);
    // Le libellé reste exact (les formules s'en servent) ; il se réduit seulement pour tenir dans la colonne.
    ecrire(wsJh, r, 5, creneau.split(' (')[0], { gras: true, couleur: COULEUR.vertFonce, reduire: true });
    ecrire(wsJh, r, 6, { formula: `COUNTIFS(${P.creneau},$E${r}&" (*")`, result: agg.n }, { format: '#,##0', horizontal: 'center' });
    ecrire(wsJh, r, 7, {
      formula: `IF(F${r}=0,"${TIRET}",IF(COUNTIFS(${P.creneau},$E${r}&" (*",${P.taux},">=0")=0,"${INDISPONIBLE}",AVERAGEIFS(${P.taux},${P.creneau},$E${r}&" (*",${P.taux},">=0")))`,
      result: valeurAgregat(agg.n, agg.taux),
    }, { format: '0.00%', horizontal: 'center', gras: true });
  });
  wsJh.getRow(25).height = 30;

  // Meilleurs créneaux (jour + heure)
  const ligneSectionTop = 34;
  wsJh.mergeCells(`A${ligneSectionTop}:M${ligneSectionTop}`);
  ecrire(wsJh, ligneSectionTop, 1, 'Meilleurs créneaux (au moins 2 publications mesurées)', { police: POLICE.titre, taille: 14, gras: true, couleur: COULEUR.vertFonce, fond: COULEUR.creme, pasDeBordure: true });
  enteteResume(35, 'Rang', 'Jour', 'Heure', 1);
  ecrire(wsJh, 35, 4, 'Nombre', { fond: COULEUR.vertFonce, couleur: COULEUR.blanc, gras: true, horizontal: 'center' });
  ecrire(wsJh, 35, 5, 'Taux moyen', { fond: COULEUR.vertFonce, couleur: COULEUR.blanc, gras: true, horizontal: 'center' });
  const creneaux: { jour: string; heure: number; agg: Agregat }[] = [];
  matrice.forEach((ligne, j) => ligne.forEach((liste, h) => {
    const agg = agreger(liste);
    if (agg.n >= 2 && agg.taux !== null) creneaux.push({ jour: JOURS_NOMS[j] ?? '', heure: h, agg });
  }));
  creneaux.sort((a, b) => (b.agg.taux ?? 0) - (a.agg.taux ?? 0) || b.agg.n - a.agg.n);
  const top = creneaux.slice(0, 10);
  if (top.length === 0) {
    ecrire(wsJh, 36, 1, 'Donnée indisponible : pas assez de publications mesurées par créneau.', { italique: true, couleur: COULEUR.discret, pasDeBordure: true });
  }
  top.forEach((c, i) => {
    const r = 36 + i;
    const fond = i % 2 === 1 ? COULEUR.zebre : undefined;
    ecrire(wsJh, r, 1, i + 1, { fond, horizontal: 'center', gras: true, couleur: COULEUR.vertFonce });
    ecrire(wsJh, r, 2, c.jour, { fond });
    ecrire(wsJh, r, 3, `${deux(c.heure)} h`, { fond, horizontal: 'center' });
    ecrire(wsJh, r, 4, c.agg.n, { fond, horizontal: 'center', format: '#,##0' });
    ecrire(wsJh, r, 5, c.agg.taux ?? INDISPONIBLE, { fond, horizontal: 'center', format: '0.00%', gras: true });
  });

  // ------------------------------------------------------------ Abonnés
  largeurs(wsAb, [26, 20, 16, 22]);
  miseEnPage(wsAb);
  titreFeuille(wsAb, 4, 'Abonnés', 'Relevés d’abonnés, page par page. Variation : écart avec le relevé précédent de la même page.');
  entetes(wsAb, 4, ['Page', 'Date et heure', 'Abonnés', 'Variation'], 30);
  const lignesAbonnes = abonnes
    .flatMap((serie) => serie.points.map((p) => ({ nom: serie.nom, date: p.date, valeur: p.abonnes })))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.date.getTime() - b.date.getTime());
  if (lignesAbonnes.length === 0) {
    ecrire(wsAb, 5, 1, 'Aucun relevé d’abonnés sur la période.', { italique: true, couleur: COULEUR.discret, pasDeBordure: true });
  }
  lignesAbonnes.forEach((l, i) => {
    const r = 5 + i;
    const fond = i % 2 === 1 ? COULEUR.zebre : undefined;
    const precedent = lignesAbonnes[i - 1];
    const variation = precedent && precedent.nom === l.nom && l.valeur !== null && precedent.valeur !== null
      ? l.valeur - precedent.valeur
      : TIRET;
    ecrire(wsAb, r, 1, l.nom, { fond, gras: true, couleur: COULEUR.vertFonce });
    ecrire(wsAb, r, 2, serieDe(l.date), { fond, format: 'dd/mm/yyyy hh:mm', horizontal: 'center' });
    ecrire(wsAb, r, 3, l.valeur ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'right' });
    ecrire(wsAb, r, 4, {
      formula: `IF(AND(A${r}=A${r - 1},ISNUMBER(C${r}),ISNUMBER(C${r - 1})),C${r}-C${r - 1},"${TIRET}")`,
      result: variation,
    }, { fond, format: '+#,##0;-#,##0;0', horizontal: 'right' });
  });
  if (lignesAbonnes.length > 0) {
    wsAb.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + lignesAbonnes.length, column: 4 } };
    wsAb.views = [{ state: 'frozen', ySplit: 4, topLeftCell: 'A5', activeCell: 'A5', showGridLines: false }];
  }

  // ------------------------------------------------------------ Alertes
  largeurs(wsAl, [20, 30, 20, 80, 14, 20]);
  miseEnPage(wsAl);
  titreFeuille(wsAl, 6, 'Alertes', 'Alertes automatiques de la période : page silencieuse, objectif en retard, publication forte, collecte arrêtée, base à migrer.');
  entetes(wsAl, 4, ['Date et heure', 'Type', 'Page', 'Message', 'Statut', 'Résolue le'], 30);
  if (alertes.length === 0) {
    ecrire(wsAl, 5, 1, 'Aucune alerte sur la période.', { italique: true, couleur: COULEUR.discret, pasDeBordure: true });
  }
  alertes.forEach((a, i) => {
    const r = 5 + i;
    const fond = i % 2 === 1 ? COULEUR.zebre : undefined;
    const statutCouleur = a.statut === 'ouverte'
      ? { fond: COULEUR.terreClair, texte: COULEUR.terreTexte }
      : a.statut === 'vue'
        ? { fond: COULEUR.orClair, texte: COULEUR.orTexte }
        : { fond: COULEUR.vertClair, texte: COULEUR.vertTexte };
    ecrire(wsAl, r, 1, serieDe(a.date), { fond, format: 'dd/mm/yyyy hh:mm', horizontal: 'center' });
    ecrire(wsAl, r, 2, TYPE_ALERTE[a.type] ?? a.type, { fond, gras: true, couleur: COULEUR.vertFonce });
    ecrire(wsAl, r, 3, a.page ?? 'Toutes les pages', { fond });
    wsAl.getRow(r).height = Math.max(30, Math.ceil(a.message.length / 80) * 14 + 8); // le message entier reste visible
    ecrire(wsAl, r, 4, a.message, { fond, retour: true });
    ecrire(wsAl, r, 5, STATUT_ALERTE[a.statut] ?? a.statut, { fond: statutCouleur.fond, couleur: statutCouleur.texte, gras: true, horizontal: 'center' });
    ecrire(wsAl, r, 6, a.resolueLe ? serieDe(a.resolueLe) : TIRET, {
      fond, format: 'dd/mm/yyyy hh:mm', horizontal: 'center',
    });
  });
  if (alertes.length > 0) {
    wsAl.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + alertes.length, column: 6 } };
  }

  // ------------------------------------------------------------ Cap 2027
  if (wsCap) {
    const datesPaliers = cap.find((c) => c.paliers.length > 0)?.paliers.map((p) => p.jour) ?? [];
    const titres = ['Page', 'Abonnés', 'Cible', 'Requis / mois (abonnés)', 'Réel / mois (abonnés)', 'Rythme tenu', 'État', 'Projection à l’échéance', ...datesPaliers.map((j) => `Palier ${formatIso(j)}`)];
    largeurs(wsCap, [30, 13, 13, 14, 14, 14, 17, 17, ...datesPaliers.map(() => 15)]);
    miseEnPage(wsCap);
    titreFeuille(wsCap, titres.length, 'Cap 2027 : le rythme à tenir',
      `Situation au ${libelleDate(genereLe)}. Rythme tenu = abonnés gagnés par mois ces 30 derniers jours ÷ abonnés à gagner chaque mois (le même nombre chaque mois) pour la cible à l’échéance.`);
    entetes(wsCap, 5, titres);
    const ratio = (c: (typeof cap)[number]) => (c.requis && c.observe !== null ? c.observe / c.requis : null);
    const tries = [...cap].sort((a, b) => (ratio(b) ?? -Infinity) - (ratio(a) ?? -Infinity));
    tries.forEach((c, i) => {
      const r = 6 + i;
      const fond = i % 2 === 1 ? COULEUR.zebre : COULEUR.blanc;
      const etat = ETAT_CAP[c.verdict] ?? ETAT_CAP.a_completer;
      const tenu = ratio(c);
      wsCap.getRow(r).height = 28;
      ecrire(wsCap, r, 1, c.nom, { fond, gras: true, couleur: COULEUR.vertFonce });
      ecrire(wsCap, r, 2, c.actuel ?? INDISPONIBLE, { fond, format: '#,##0', horizontal: 'right' });
      ecrire(wsCap, r, 3, c.cible ?? A_COMPLETER, { fond, format: '#,##0', horizontal: 'right' });
      ecrire(wsCap, r, 4, c.requis === null ? A_COMPLETER : Math.round(c.requis), { fond, format: '+#,##0;−#,##0;0', horizontal: 'right' });
      ecrire(wsCap, r, 5, c.observe === null ? A_COMPLETER : Math.round(c.observe), { fond, format: '+#,##0;−#,##0;0', horizontal: 'right' });
      ecrire(wsCap, r, 6, c.verdict === 'atteint' ? 'Atteint' : tenu ?? A_COMPLETER, {
        fond, format: '0%', horizontal: 'right', gras: true, couleur: etat?.texte,
      });
      ecrire(wsCap, r, 7, etat?.libelle ?? A_COMPLETER, { fond: etat?.fond, couleur: etat?.texte, gras: true, horizontal: 'center' });
      ecrire(wsCap, r, 8, c.projection ?? A_COMPLETER, { fond, format: '#,##0', horizontal: 'right' });
      datesPaliers.forEach((jour, k) => {
        const palier = c.paliers.find((p) => p.jour === jour);
        ecrire(wsCap, r, 9 + k, palier ? palier.abonnes : A_COMPLETER, { fond, format: '#,##0', horizontal: 'right' });
      });
    });
    const rNote = 7 + tries.length;
    wsCap.mergeCells(rNote, 1, rNote, titres.length);
    ecrire(wsCap, rNote, 1, 'Classement par rythme tenu, jamais par taille de page. Projection = abonnés à l’échéance si le rythme des 30 derniers jours continue. Paliers = abonnés à atteindre à chaque fin de trimestre pour tenir la cible.', {
      italique: true, couleur: COULEUR.discret, retour: true, pasDeBordure: true,
    });
    wsCap.getRow(rNote).height = 34;
  }

  // ------------------------------------------------------------ Leviers
  if (wsLev) {
    largeurs(wsLev, [26, 14, 30, 58, 64, 44]);
    miseEnPage(wsLev);
    titreFeuille(wsLev, 6, 'Leviers de croissance, par page',
      `Par ordre de priorité, au ${libelleDate(genereLe)}. Chaque levier cite son constat chiffré et sa source.`);
    entetes(wsLev, 5, ['Page', 'Priorité', 'Levier', 'Constat', 'À faire', 'Source']);
    let r = 6;
    cap.forEach((c, i) => {
      const fond = i % 2 === 1 ? COULEUR.zebre : COULEUR.blanc;
      const leviers = c.leviers.length > 0 ? c.leviers : [null];
      for (const l of leviers) {
        const niveau = l ? (NIVEAU_LEVIER[l.niveau] ?? NIVEAU_LEVIER.attention) : null;
        const plusLong = Math.max((l?.constat ?? '').length / 56, (l?.action ?? '').length / 62, (l?.repere ?? '').length / 42, 1);
        wsLev.getRow(r).height = Math.max(32, Math.ceil(plusLong) * 14 + 10);
        ecrire(wsLev, r, 1, c.nom, { fond, gras: true, couleur: COULEUR.vertFonce, retour: true });
        ecrire(wsLev, r, 2, niveau?.libelle ?? A_COMPLETER, { fond: niveau?.fond ?? fond, couleur: niveau?.texte, gras: true, horizontal: 'center' });
        ecrire(wsLev, r, 3, l?.titre ?? A_COMPLETER, { fond, gras: true, retour: true });
        ecrire(wsLev, r, 4, l?.constat ?? 'Pas encore assez de publications ou de relevés pour conclure.', { fond, retour: true });
        ecrire(wsLev, r, 5, l?.action ?? A_COMPLETER, { fond, retour: true, couleur: COULEUR.texte });
        ecrire(wsLev, r, 6, l?.repere ?? '', { fond, retour: true, taille: 9, couleur: COULEUR.discret });
        r += 1;
      }
    });
    wsLev.autoFilter = { from: { row: 5, column: 1 }, to: { row: Math.max(6, r - 1), column: 6 } };
  }

  // ------------------------------------------------------------ Programme de la semaine
  if (wsProg) {
    const premier = programmes[0];
    largeurs(wsProg, [24, 22, 12, 22, 70, 62]);
    miseEnPage(wsProg);
    titreFeuille(wsProg, 6, 'Programme de la semaine',
      premier ? `Semaine du ${formatIso(premier.lundi)} au ${formatIso(premier.dimanche)} : quoi publier, quand, et pourquoi, page par page.` : 'Quoi publier, quand, et pourquoi.');
    entetes(wsProg, 5, ['Page', 'Jour', 'Heure', 'Format', 'Sujet', 'Pourquoi']);
    let r = 6;
    for (const g of programmes) {
      // Bandeau de la page : l'objectif de la semaine en une ligne.
      wsProg.mergeCells(r, 1, r, 6);
      const resume = `${g.nom} · ${g.total} publications (${g.reels} Reel(s), ${g.albums} album(s), ${g.photos} photo(s))`
        + (g.abonnesSemaine !== null ? ` · objectif de la semaine : +${fr(g.abonnesSemaine)} abonnés` : ' · objectif de la semaine : À compléter');
      ecrire(wsProg, r, 1, resume, { gras: true, taille: 11, couleur: COULEUR.blanc, fond: COULEUR.vert, pasDeBordure: true });
      wsProg.getRow(r).height = 26;
      r += 1;
      let jourPrecedent = '';
      for (const c of g.creneaux) {
        const f = FORMAT_PROGRAMME[c.format] ?? FORMAT_PROGRAMME.photo;
        const nomDuJour = `${JOURS[(new Date(`${c.jour}T00:00:00Z`).getUTCDay() + 6) % 7] ?? ''} ${formatIso(c.jour).slice(0, 5)}`;
        const nouveauJour = c.jour !== jourPrecedent;
        jourPrecedent = c.jour;
        const lignes = Math.ceil(Math.max(c.sujet.length / 68, c.pourquoi.length / 64, 1));
        wsProg.getRow(r).height = Math.max(30, lignes * 14 + 10);
        const fond = COULEUR.blanc;
        ecrire(wsProg, r, 1, g.nom, { fond, couleur: COULEUR.discret, taille: 9 });
        ecrire(wsProg, r, 2, nouveauJour ? nomDuJour : '', { fond, gras: true, couleur: COULEUR.vertFonce });
        ecrire(wsProg, r, 3, c.heure !== null ? `${c.heure} h` : c.horaire === 'libre' ? 'Heure libre' : A_COMPLETER, { fond, horizontal: 'center', gras: c.heure !== null });
        ecrire(wsProg, r, 4, f?.libelle ?? c.format, { fond: f?.fond, couleur: f?.texte, gras: true, horizontal: 'center' });
        ecrire(wsProg, r, 5, texteUnLigne(c.sujet), { fond, retour: true });
        ecrire(wsProg, r, 6, c.pourquoi, { fond, retour: true, taille: 9, couleur: COULEUR.texte2 });
        r += 1;
      }
      r += 1;
    }
  }

  // ------------------------------------------------------------ Notes
  largeurs(wsNo, [30, 120]);
  miseEnPage(wsNo);
  titreFeuille(wsNo, 2, 'Notes et méthode', 'Comment lire ce fichier, et comment chaque chiffre est calculé.');
  const notes: [string, string][] = [
    ['Période et fuseau', `Du ${du} au ${au}. Toutes les heures sont celles de Madagascar (UTC+3), publication et relevé compris.`],
    ['Source', 'Chiffres collectés automatiquement via l’API Meta (Graph), complétés par l’historique importé. Aucun chiffre n’est estimé.'],
    ['Donnée indisponible', 'Meta ne fournit pas cette mesure (par exemple les vues ou la portée), ou la collecte n’est pas encore faite. Ce n’est jamais un zéro : les totaux ignorent ces valeurs.'],
    ['— (tiret)', 'Aucune publication sur la période ou la semaine : il n’y a rien à mesurer.'],
    ['À compléter', 'Information absente de la base (format, texte, sujet). Elle se complète dans l’application.'],
    ['Taux d’engagement', '(J’aime + commentaires + partages) ÷ abonnés de la page au moment du relevé. La portée reste affichée à titre indicatif : elle n’est pas la base du taux. Sans nombre d’abonnés : « Donnée indisponible ».'],
    ['Progression vers l’objectif', 'Abonnés actuels ÷ cible × 100. Les pages se comparent sur leur progression et sur leur taux d’engagement, jamais sur les seuls chiffres bruts.'],
    ['Statut de l’objectif (Cap 2027)', 'Abonnés nets gagnés par mois ces 30 derniers jours (14 jours de relevés au minimum) ÷ abonnés à gagner chaque mois, le même nombre chaque mois, pour atteindre la cible à l’échéance. 110 % ou plus : En avance ; 90 % ou plus : Dans le rythme ; 50 % ou plus : À accélérer ; en dessous : En retard ; échéance passée sans cible atteinte : En retard. Situation au jour de l’export.'],
    ['Leviers et programme', 'Tirés des données de chaque page (cadence, rafales, formats, heures, contenus repris) et de repères publics : Meta (Transparency Center 2026, annonces de juillet 2025 et mars 2026 sur le contenu original), Buffer (2026), Socialinsider (2026), Rival IQ (2026). Chaque ligne cite son chiffre et sa source.'],
    ['Score /100', 'Progression vers l’objectif (30 points), engagement moyen relatif à la meilleure page (25 points) et portée moyenne relative (20 points), ramenés sur 100. Une composante sans donnée n’est pas comptée comme zéro : le score est marqué « partiel » dans la cellule.'],
    ['Indice vs moyenne', 'Taux de la publication ÷ taux moyen de la période. 2,00× veut dire deux fois la moyenne.'],
    ['Classement', 'Trié par taux d’engagement, puis par J’aime, puis par date. Les photos sont celles des 20 meilleures publications ; les autres restent dans l’application.'],
    ['Ton et appel à l’action', 'Détectés automatiquement à partir du texte, par des règles simples : à vérifier. Le sujet est à compléter à la main.'],
    ['Semaines et mois', 'Semaines ISO (lundi au dimanche), notées AAAA-Snn. Mois notés AAAA · mois.'],
    ['Totaux et formules', 'Les totaux et indicateurs sont des formules Excel : ils se recalculent si une valeur change. Les totaux en haut de la feuille Publications s’adaptent aux filtres.'],
    ['Colonne masquée', 'La colonne « Heure (h) » de la feuille Publications est masquée : elle alimente la feuille « Jours et heures ». Pour l’afficher, clic droit sur l’en-tête de la colonne E, puis Afficher.'],
    ['Confidentialité', 'Les responsables des pages ne figurent pas dans ce fichier.'],
    ['Généré le', `${libelleDate(genereLe)} à ${libelleHeure(genereLe)} (heure de Madagascar).`],
  ];
  notes.forEach(([sujet, detail], i) => {
    const r = 4 + i;
    wsNo.getRow(r).height = Math.max(34, Math.ceil(detail.length / 110) * 14 + 8);
    ecrire(wsNo, r, 1, sujet, { gras: true, couleur: COULEUR.vertFonce, fond: i % 2 === 1 ? COULEUR.zebre : undefined });
    ecrire(wsNo, r, 2, detail, { retour: true, fond: i % 2 === 1 ? COULEUR.zebre : undefined });
  });

  const tampon = await wb.xlsx.writeBuffer();
  return Buffer.from(tampon);
}
