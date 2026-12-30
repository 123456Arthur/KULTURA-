// Règles « pourquoi ça a percé » pour l’image : cadrage, lumière, netteté. Fonctions pures, sans lecture de pixels
// (la lecture est dans image-stats.ts). Les seuils sont indicatifs : ils servent à signaler, pas à juger l’esthétique.
import type { Facteur } from './pourquoi-percee';

/** Mesures d’une image, calculées sur une version réduite à 800 px de large. */
export interface StatsImage {
  /** Largeur d’origine de l’image enregistrée, en pixels (après rotation EXIF). */
  largeur: number;
  hauteur: number;
  /** Largeur / hauteur, mesuré sur la version analysée. */
  ratio: number;
  /** Luminosité moyenne, de 0 (noir) à 1 (blanc). */
  luminosite: number;
  /** Écart-type normalisé des niveaux de gris, de 0 à 1 : le relief de l’image. */
  contraste: number;
  /** Variance du laplacien : plus elle est haute, plus il y a de détails nets. */
  nettete: number;
}

export type OrigineImage = 'meta' | 'capture';

/** Le format portrait 4:5 occupe le plus d’écran dans le fil Facebook sur téléphone. */
const RATIO_4_5 = 0.8;
export const SEUIL_CONTRASTE_FAIBLE = 0.12;
export const SEUIL_CONTRASTE_BON = 0.18;
export const SEUIL_NETTETE_FAIBLE = 60;
export const SEUIL_NETTETE_BONNE = 250;
/** Résolution minimale conseillée pour un fil mobile, mesurée seulement sur une image importée par capture. */
export const LARGEUR_MINIMALE_PX = 1080;

const pourcent = (v: number): string => `${Math.round(v * 100)} %`;

/** Cadrage : portrait 4:5 et carré sont favorisés dans le fil ; une image enregistrée trop petite est signalée. */
function cadrage(stats: StatsImage, origine: OrigineImage): Facteur {
  const base = { cle: 'image-cadrage', nom: 'Cadrage et format' };
  if (origine === 'capture' && stats.largeur > 0 && stats.largeur < LARGEUR_MINIMALE_PX) {
    return {
      ...base,
      statut: 'point_faible',
      constat: `Image de ${stats.largeur} px de large : trop petite pour rester nette sur un écran de téléphone.`,
      conseil: `Exportez-la en ${LARGEUR_MINIMALE_PX} px de large minimum (4:5 : ${LARGEUR_MINIMALE_PX} × 1350 px).`,
    };
  }
  if (Math.abs(stats.ratio - RATIO_4_5) <= 0.03) {
    return { ...base, statut: 'atout', constat: 'Format portrait 4:5 : c’est celui qui occupe le plus d’écran dans le fil mobile.', conseil: null };
  }
  if (Math.abs(stats.ratio - 1) <= 0.03) {
    return { ...base, statut: 'atout', constat: 'Format carré : bien lisible dans le fil mobile.', conseil: null };
  }
  return { ...base, statut: 'neutre', constat: '', conseil: null };
}

/** Lumière : une image trop sombre ou trop claire perd ses détails sur téléphone. */
function lumiere(stats: StatsImage): Facteur {
  const base = { cle: 'image-lumiere', nom: 'Lumière' };
  if (stats.luminosite < 0.25) {
    return {
      ...base,
      statut: 'point_faible',
      constat: `Image sombre : luminosité moyenne de ${pourcent(stats.luminosite)}.`,
      conseil: 'Éclairez le sujet de face (fenêtre, lumière du jour) ou augmentez l’exposition avant de publier.',
    };
  }
  if (stats.luminosite > 0.85) {
    return {
      ...base,
      statut: 'point_faible',
      constat: `Image très claire : luminosité moyenne de ${pourcent(stats.luminosite)}, avec un risque de zones brûlées.`,
      conseil: 'Réduisez l’exposition ou évitez le contre-jour direct.',
    };
  }
  if (stats.luminosite >= 0.35 && stats.luminosite <= 0.7) {
    return { ...base, statut: 'atout', constat: `Lumière équilibrée : luminosité moyenne de ${pourcent(stats.luminosite)}.`, conseil: null };
  }
  return { ...base, statut: 'neutre', constat: '', conseil: null };
}

/** Netteté et contraste : une image floue ou plate retient moins le regard. */
function nettete(stats: StatsImage): Facteur {
  const base = { cle: 'image-nettete', nom: 'Netteté et contraste' };
  if (stats.contraste < SEUIL_CONTRASTE_FAIBLE) {
    return {
      ...base,
      statut: 'point_faible',
      constat: `Contraste faible (${pourcent(stats.contraste)}) : l’image manque de relief.`,
      conseil: 'Augmentez légèrement le contraste, ou choisissez un sujet net sur un fond uni.',
    };
  }
  if (stats.nettete < SEUIL_NETTETE_FAIBLE) {
    return {
      ...base,
      statut: 'point_faible',
      constat: 'Image peu nette selon l’indicateur de netteté.',
      conseil: 'Stabilisez l’appareil, nettoyez l’objectif et placez le sujet au premier plan.',
    };
  }
  if (stats.nettete >= SEUIL_NETTETE_BONNE && stats.contraste >= SEUIL_CONTRASTE_BON) {
    return { ...base, statut: 'atout', constat: 'Image nette et contrastée.', conseil: null };
  }
  return { ...base, statut: 'neutre', constat: '', conseil: null };
}

/**
 * Trois constats sur l’image. Les constats « neutres » ne sont pas renvoyés : ils ne disent rien d’utile.
 * Une image Meta est une version réduite : sa résolution n’est donc jamais jugée.
 */
export function facteursImage(stats: StatsImage, origine: OrigineImage): Facteur[] {
  return [cadrage(stats, origine), lumiere(stats), nettete(stats)].filter((f) => f.statut !== 'neutre');
}

/** Constat affiché quand aucune image n’est disponible pour la publication. */
export const FACTEUR_IMAGE_ABSENTE: Facteur = {
  cle: 'image',
  nom: 'Photo ou vidéo',
  statut: 'a_completer',
  constat: 'Aucune image enregistrée pour cette publication : ajoutez une capture pour analyser la photo.',
  conseil: null,
};
