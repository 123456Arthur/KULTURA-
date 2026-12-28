// Actualisation des publications : quand mesurer à nouveau une publication, et quelle mesure d’une autre publication
// sert à la comparer « au même âge ». Fonctions pures : ni base de données, ni appel à Meta.

const HEURE_MS = 60 * 60 * 1000;

/** Écart minimal toléré, en heures, entre deux âges comparés (au moins 12 h). */
export const TOLERANCE_MIN_HEURES = 12;
/** Écart toléré en proportion de l’âge comparé (10 %). */
export const TOLERANCE_RELATIVE = 0.1;

/** Âge d’une publication à un instant donné, en heures. Jamais négatif. */
export function ageEnHeures(publieLe: Date, instant: Date): number {
  return Math.max(0, (instant.getTime() - publieLe.getTime()) / HEURE_MS);
}

/**
 * Délai entre deux mesures, selon l’âge de la publication :
 * moins de 3 jours : toutes les 6 h ; moins de 30 jours : chaque jour ;
 * moins de 90 jours : chaque semaine ; au-delà : chaque mois.
 */
export function intervalleActualisationHeures(ageHeures: number): number {
  if (ageHeures < 3 * 24) return 6;
  if (ageHeures < 30 * 24) return 24;
  if (ageHeures < 90 * 24) return 7 * 24;
  return 30 * 24;
}

/** Date de la prochaine mesure automatique, calculée depuis la dernière mesure. */
export function prochaineMesureLe(publieLe: Date, derniereMesureLe: Date): Date {
  const intervalle = intervalleActualisationHeures(ageEnHeures(publieLe, derniereMesureLe));
  return new Date(derniereMesureLe.getTime() + intervalle * HEURE_MS);
}

export interface CandidatActualisation {
  id: string;
  publieLe: Date;
  /** Null : publication jamais mesurée. Elle relève de la capture à 36 h, pas de l’actualisation. */
  derniereMesureLe: Date | null;
}

/**
 * Publications à actualiser maintenant : celles dont le délai est écoulé, la plus en retard d’abord.
 * Le retard se mesure en proportion du délai (et non en heures brutes), pour que les jeunes publications
 * ne soient pas négligées au profit des anciennes. Au plus `limite` identifiants.
 */
export function choisirAActualiser(candidats: CandidatActualisation[], maintenant: Date, limite: number): string[] {
  if (limite <= 0) return [];
  return candidats
    .flatMap((c) => {
      if (c.derniereMesureLe === null) return [];
      const intervalle = intervalleActualisationHeures(ageEnHeures(c.publieLe, c.derniereMesureLe)) * HEURE_MS;
      const ecoule = (maintenant.getTime() - c.derniereMesureLe.getTime()) / intervalle;
      return [{ id: c.id, ecoule }];
    })
    .filter((c) => c.ecoule >= 1)
    .sort((a, b) => b.ecoule - a.ecoule)
    .slice(0, limite)
    .map((c) => c.id);
}

/** Nombre d’actualisations automatiques encore permises cette heure, borné par la limite de la passe. */
export function budgetActualisation(dejaCetteHeure: number, plafondParHeure: number, limiteParPasse: number): number {
  return Math.max(0, Math.min(limiteParPasse, plafondParHeure - dejaCetteHeure));
}

/** Écart d’âge toléré pour comparer deux publications « au même âge ». */
export function toleranceAgeHeures(ageCible: number): number {
  return Math.max(TOLERANCE_MIN_HEURES, ageCible * TOLERANCE_RELATIVE);
}

/** La mesure dont l’âge est le plus proche de `ageCible`, si elle reste dans la tolérance ; sinon null. */
export function mesureAAge<T extends { ageHeures: number }>(mesures: T[], ageCible: number): T | null {
  let meilleure: T | null = null;
  let ecartMin = Number.POSITIVE_INFINITY;
  for (const m of mesures) {
    const ecart = Math.abs(m.ageHeures - ageCible);
    if (ecart < ecartMin) {
      meilleure = m;
      ecartMin = ecart;
    }
  }
  return meilleure !== null && ecartMin <= toleranceAgeHeures(ageCible) ? meilleure : null;
}
