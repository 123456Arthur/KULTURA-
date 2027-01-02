// Atelier de contenu : ce qui a fait réagir les publications d’une page, lu dans ses propres mesures.
// Règles fixes et explicables. Une comparaison avec moins de MIN_POUR_COMPARER publications de part et d’autre
// reste « À compléter » : aucune moyenne n’est affichée sur quelques cas. Les textes repris sont les vrais textes publiés.
import { MOTS_APPEL, scoreEngagement } from './analyse';

export const MIN_POUR_COMPARER = 5;
const MAX_LISTE = 5;
const MAX_ACCROCHE = 120;
const MAX_PHRASE = 160;
const MIN_INTERACTIONS_POUR_PART = 10;
const REGEX_VIDEO = /vid[eé]o/i;

export interface PublicationAtelier {
  id: string;
  publieeAt: string;
  format: string | null;
  texte: string | null;
  lien: string | null;
  reactions: number | null;
  commentaires: number | null;
  partages: number | null;
  vues: number | null;
  aPhoto: boolean;
}

export interface Comparaison {
  libelle: string;
  nombreAvec: number;
  nombreSans: number;
  medianeAvec: number | null;
  medianeSans: number | null;
  /** Écart entre les deux médianes, en pourcentage. Null tant que la comparaison n’est pas fiable. */
  ecartPourcent: number | null;
}

export interface AccrocheQuiMarche {
  id: string;
  publieeAt: string;
  format: string | null;
  accroche: string;
  reactions: number | null;
  commentaires: number | null;
  partages: number | null;
  vues: number | null;
  score: number;
  lien: string | null;
}

export interface PhraseQuiFaitReagir {
  id: string;
  publieeAt: string;
  format: string | null;
  phrase: string;
  reactions: number;
  commentaires: number;
  /** Part des réactions et commentaires qui sont des commentaires. */
  partDesCommentaires: number;
  lien: string | null;
}

export interface RepereVideos {
  nombre: number;
  scoreVideos: Comparaison;
  vues: Comparaison;
  meilleures: { id: string; accroche: string; score: number; vues: number | null; lien: string | null; publieeAt: string }[];
}

export interface AtelierDonnees {
  base: { publications: number; mesurees: number; avecTexte: number; videos: number; minimum: number };
  accroches: { meilleures: AccrocheQuiMarche[]; reperes: Comparaison[] };
  legendes: { reperes: Comparaison[] };
  commentaires: { phrases: PhraseQuiFaitReagir[]; repere: Comparaison };
  videos: RepereVideos;
}

export interface TraitsAccroche {
  question: boolean;
  chiffre: boolean;
  exclamation: boolean;
  emoji: boolean;
  adresse: boolean;
  courte: boolean;
}

/** Un trait de publication : son nom dans les repères, et le test qui dit si une publication le porte. */
export interface TraitPublication {
  libelle: string;
  present: (p: PublicationAtelier) => boolean;
}

const nettoyer = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Adresses web retirées avant de chercher une question ou un appel : un « ? » dans un lien n’en est pas une. */
const sansAdresses = (s: string) => s.replace(/https?:\/\/\S+/gi, ' ');
const segmenteur = new Intl.Segmenter('fr', { granularity: 'grapheme' });

/** Coupe à un nombre de caractères visibles (un emoji ou un drapeau compte pour un), avec une fin « … ». */
function coupe(texte: string, max: number): string {
  const caracteres = Array.from(segmenteur.segment(texte), (s) => s.segment);
  return caracteres.length > max ? `${caracteres.slice(0, max - 1).join('').trimEnd()}…` : texte;
}

function mediane(valeurs: number[]): number | null {
  if (valeurs.length === 0) return null;
  const triees = [...valeurs].sort((a, b) => a - b);
  const milieu = Math.floor(triees.length / 2);
  if (triees.length % 2 === 1) return triees[milieu] ?? null;
  return ((triees[milieu - 1] ?? 0) + (triees[milieu] ?? 0)) / 2;
}

/**
 * Score de comparaison : réactions + commentaires, comme dans « pourquoi ça a marché ».
 * Le taux du classement (abonnés et partages compris) est une autre mesure.
 */
function score(p: PublicationAtelier): number | null {
  return scoreEngagement({ reactions: p.reactions, commentaires: p.commentaires });
}

/** Première ligne non vide du texte, espaces réduits, coupée à 120 caractères. */
export function premiereLigne(texte: string | null): string | null {
  if (!texte) return null;
  const lignes = texte.split(/\r?\n/).map(nettoyer).filter((l) => l !== '');
  const premiere = lignes[0];
  if (!premiere) return null;
  // Une première ligne qui n'est qu'un en-tête (« CHINE: », « 🇮🇳 INDE », « FLASH - MALI ») ne dit pas le sujet :
  // on y ajoute la ligne suivante.
  const mots = premiere.split(/\s+/).filter((m) => /\p{L}/u.test(m));
  const entete = (mots.length <= 2 || /[:：]\s*$/.test(premiere)) && lignes[1];
  const ligne = entete ? `${premiere.replace(/\s*[:：]\s*$/, '')} : ${lignes[1]}` : premiere;
  return coupe(ligne, MAX_ACCROCHE);
}

/** La dernière phrase qui invite à réagir : une question ou un appel à l’action. Null si le texte n’en contient pas. */
export function phraseDeReaction(texte: string | null): string | null {
  if (!texte) return null;
  const morceaux = sansAdresses(texte).split(/\r?\n|(?<=[.!?])\s+/).map(nettoyer).filter((m) => m !== '');
  const phrase = [...morceaux].reverse().find((m) => m.includes('?') || MOTS_APPEL.test(m));
  return phrase ? coupe(phrase, MAX_PHRASE) : null;
}

/** Traits de la première ligne : ce qui frappe dans une accroche. Une adresse web ne compte pour aucun trait. */
export function traitsAccroche(texte: string | null): TraitsAccroche | null {
  const premiere = premiereLigne(texte);
  if (premiere === null) return null;
  const sansLien = nettoyer(sansAdresses(premiere));
  return {
    question: sansLien.includes('?'),
    chiffre: /\d/.test(sansLien),
    exclamation: sansLien.includes('!'),
    emoji: /\p{Extended_Pictographic}/u.test(sansLien),
    adresse: /\bvous\b/i.test(sansLien),
    courte: Array.from(premiere).length <= 60,
  };
}

/**
 * Compare la médiane d’une mesure entre les publications qui ont un trait et les autres.
 * Sans MIN_POUR_COMPARER publications de chaque côté (et une médiane positive), l’écart reste null : « À compléter ».
 */
export function comparer(
  libelle: string,
  publications: PublicationAtelier[],
  mesure: (p: PublicationAtelier) => number | null,
  trait: (p: PublicationAtelier) => boolean,
): Comparaison {
  const avec: number[] = [];
  const sans: number[] = [];
  for (const p of publications) {
    const valeur = mesure(p);
    if (valeur === null) continue;
    (trait(p) ? avec : sans).push(valeur);
  }
  const medianeAvec = mediane(avec);
  const medianeSans = mediane(sans);
  const fiable =
    avec.length >= MIN_POUR_COMPARER &&
    sans.length >= MIN_POUR_COMPARER &&
    medianeAvec !== null &&
    medianeSans !== null &&
    medianeSans > 0;
  return {
    libelle,
    nombreAvec: avec.length,
    nombreSans: sans.length,
    medianeAvec: fiable ? medianeAvec : null,
    medianeSans: fiable ? medianeSans : null,
    ecartPourcent: fiable && medianeAvec !== null && medianeSans !== null ? (medianeAvec / medianeSans - 1) * 100 : null,
  };
}

export function accrochesQuiMarchent(publications: PublicationAtelier[]): AccrocheQuiMarche[] {
  const classees: AccrocheQuiMarche[] = [];
  for (const p of publications) {
    const valeur = score(p);
    const accroche = premiereLigne(p.texte);
    if (valeur === null || accroche === null) continue;
    classees.push({
      id: p.id,
      publieeAt: p.publieeAt,
      format: p.format,
      accroche,
      reactions: p.reactions,
      commentaires: p.commentaires,
      partages: p.partages,
      vues: p.vues,
      score: valeur,
      lien: p.lien,
    });
  }
  return classees.sort((a, b) => b.score - a.score).slice(0, MAX_LISTE);
}

const longueurLegende = (p: PublicationAtelier) => Array.from(p.texte ?? '').length;

/** Traits des accroches, dans l’ordre des repères affichés. */
export const TRAITS_ACCROCHE: TraitPublication[] = [
  { libelle: 'Accroche avec une question', present: (p) => traitsAccroche(p.texte)?.question === true },
  { libelle: 'Accroche avec un chiffre', present: (p) => traitsAccroche(p.texte)?.chiffre === true },
  { libelle: 'Accroche avec un point d’exclamation', present: (p) => traitsAccroche(p.texte)?.exclamation === true },
  { libelle: 'Accroche avec un emoji', present: (p) => traitsAccroche(p.texte)?.emoji === true },
  { libelle: 'Accroche qui s’adresse à « vous »', present: (p) => traitsAccroche(p.texte)?.adresse === true },
  { libelle: 'Accroche courte (60 caractères ou moins)', present: (p) => traitsAccroche(p.texte)?.courte === true },
];

/** Traits des légendes. Une publication sans texte ne porte aucun de ces traits. */
export const TRAITS_LEGENDE: TraitPublication[] = [
  { libelle: 'Légende courte (150 caractères ou moins)', present: (p) => p.texte !== null && longueurLegende(p) <= 150 },
  {
    libelle: 'Légende moyenne (151 à 400 caractères)',
    present: (p) => p.texte !== null && longueurLegende(p) > 150 && longueurLegende(p) <= 400,
  },
  { libelle: 'Légende longue (plus de 400 caractères)', present: (p) => p.texte !== null && longueurLegende(p) > 400 },
  {
    libelle: 'Légende avec une invitation à réagir (question ou appel)',
    present: (p) => phraseDeReaction(p.texte) !== null,
  },
  { libelle: 'Légende avec des mots-clics', present: (p) => /#\p{L}/u.test(p.texte ?? '') },
  { libelle: 'Légende avec des emojis', present: (p) => /\p{Extended_Pictographic}/u.test(p.texte ?? '') },
  { libelle: 'Légende sur plusieurs lignes', present: (p) => /\n/.test(p.texte ?? '') },
];

/** Trait « vidéo ». Son repère de comparaison est celui des formats (voir reperesVideos). */
export const TRAIT_VIDEO: TraitPublication = {
  libelle: 'Vidéo',
  present: (p) => REGEX_VIDEO.test(p.format ?? ''),
};

export function reperesAccroches(publications: PublicationAtelier[]): Comparaison[] {
  return TRAITS_ACCROCHE.map((t) => comparer(t.libelle, publications, score, t.present));
}

export function reperesLegendes(publications: PublicationAtelier[]): Comparaison[] {
  return TRAITS_LEGENDE.map((t) => comparer(t.libelle, publications, score, t.present));
}

/** Phrases d’invitation des publications qui ont fait le plus commenter (part des commentaires dans les interactions). */
export function phrasesQuiFontReagir(publications: PublicationAtelier[]): PhraseQuiFaitReagir[] {
  const retenues: PhraseQuiFaitReagir[] = [];
  for (const p of publications) {
    const phrase = phraseDeReaction(p.texte);
    if (phrase === null || p.reactions === null || p.commentaires === null) continue;
    const total = p.reactions + p.commentaires;
    // Une phrase « qui fait commenter » doit avoir eu des commentaires : sans commentaire, elle n'a rien prouvé.
    if (total < MIN_INTERACTIONS_POUR_PART || p.commentaires < 1) continue;
    retenues.push({
      id: p.id,
      publieeAt: p.publieeAt,
      format: p.format,
      phrase,
      reactions: p.reactions,
      commentaires: p.commentaires,
      partDesCommentaires: p.commentaires / total,
      lien: p.lien,
    });
  }
  return retenues
    .sort((a, b) => b.partDesCommentaires - a.partDesCommentaires || b.commentaires - a.commentaires)
    .slice(0, MAX_LISTE);
}

export function reperesVideos(publications: PublicationAtelier[]): RepereVideos {
  const estVideo = (p: PublicationAtelier) => REGEX_VIDEO.test(p.format ?? '');
  const avecFormat = publications.filter((p) => p.format !== null);
  const meilleures = avecFormat
    .filter((p) => estVideo(p) && score(p) !== null && premiereLigne(p.texte) !== null)
    .map((p) => ({
      id: p.id,
      accroche: premiereLigne(p.texte) ?? '',
      score: score(p) ?? 0,
      vues: p.vues,
      lien: p.lien,
      publieeAt: p.publieeAt,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  return {
    nombre: avecFormat.filter(estVideo).length,
    scoreVideos: comparer('Score des vidéos contre les autres formats', avecFormat, score, estVideo),
    vues: comparer('Vues des vidéos contre les autres formats', avecFormat, (p) => p.vues, estVideo),
    meilleures,
  };
}

/** Tous les repères de l’atelier, à partir des publications mesurées d’une page. */
export function construireAtelier(publications: PublicationAtelier[]): AtelierDonnees {
  const mesurees = publications.filter((p) => score(p) !== null);
  const avecTexte = mesurees.filter((p) => premiereLigne(p.texte) !== null);
  return {
    base: {
      publications: publications.length,
      mesurees: mesurees.length,
      avecTexte: avecTexte.length,
      // Même périmètre que la section vidéos : seulement les vidéos dont la mesure est connue.
      videos: mesurees.filter((p) => REGEX_VIDEO.test(p.format ?? '')).length,
      minimum: MIN_POUR_COMPARER,
    },
    accroches: { meilleures: accrochesQuiMarchent(avecTexte), reperes: reperesAccroches(avecTexte) },
    legendes: { reperes: reperesLegendes(avecTexte) },
    commentaires: {
      phrases: phrasesQuiFontReagir(avecTexte),
      repere: comparer(
        'Commentaires : légende avec une invitation à réagir',
        avecTexte,
        (p) => p.commentaires,
        (p) => phraseDeReaction(p.texte) !== null,
      ),
    },
    videos: reperesVideos(mesurees),
  };
}
