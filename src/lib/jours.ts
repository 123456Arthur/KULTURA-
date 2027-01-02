// Dates au format AAAA-MM-JJ (jour calendaire, sans heure) et relevé d'abonnés d'un jour.
export type PointAbonnes = { jour: string; abonnes: number };

export const MS_JOUR = 86_400_000;

export function joursEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_JOUR);
}

export function ajouterJours(jour: string, n: number): string {
  return new Date(Date.parse(`${jour}T00:00:00Z`) + n * MS_JOUR).toISOString().slice(0, 10);
}
