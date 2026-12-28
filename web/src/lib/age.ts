/** Âge d’une publication, lisible : « moins d’une heure », « 36 h », « 3 j ». */
export function libelleAge(heures: number): string {
  if (heures < 1) return 'moins d’une heure';
  if (heures < 48) return `${Math.round(heures)} h`;
  return `${Math.round(heures / 24)} j`;
}

/** Ce qui a produit une mesure, dit simplement à l’utilisatrice. */
export function libelleOrigine(origine: string): string {
  switch (origine) {
    case 'capture_36h': return 'Capture à 36 h';
    case 'import': return 'Import historique';
    case 'actualisation': return 'Actualisation automatique';
    case 'manuelle': return 'Actualisation manuelle';
    default: return origine;
  }
}
