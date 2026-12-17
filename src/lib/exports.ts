// Export CSV. Les valeurs nulles deviennent « Donnée indisponible », jamais 0.
export const LIBELLE_INDISPONIBLE = 'Donnée indisponible';

function cellule(valeur: unknown): string {
  if (valeur === null || valeur === undefined) return LIBELLE_INDISPONIBLE;
  const texte = String(valeur);
  // Protection contre l'injection de formules dans un tableur.
  const securise = /^[=+\-@]/.test(texte) ? `'${texte}` : texte;
  return /[",\n;]/.test(securise) ? `"${securise.replace(/"/g, '""')}"` : securise;
}

export function versCsv(colonnes: string[], lignes: Record<string, unknown>[]): string {
  const entete = colonnes.join(';');
  const corps = lignes.map((l) => colonnes.map((c) => cellule(l[c])).join(';'));
  // BOM UTF-8 pour un bon affichage dans Excel
  return '﻿' + [entete, ...corps].join('\n');
}
