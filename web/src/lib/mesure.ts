// Libellés des mesures d'une publication à l'écran. Une mesure absente n'est jamais affichée comme un zéro.
// Même règle que l'export Excel (src/lib/mesure.ts côté serveur).
const FUSEAU = 'Indian/Antananarivo';
const STATUTS_EN_ATTENTE = new Set(['planifiee', 'en_cours', 'en_retry']);

const LIBELLES: Record<string, string> = {
  likes: 'J’aime',
  comments: 'Commentaires',
  shares: 'Partages',
  views: 'Vues',
  reach: 'Portée',
  impressions: 'Impressions',
  engagement_rate: 'Taux d’engagement',
  followers_at_capture: 'Abonnés à la capture',
};

/** Métriques que Meta ne fournit pas pour toutes les publications. */
export const NON_FOURNIES_PAR_META = ['views', 'reach', 'impressions'];

export function libelleMetrique(cle: string): string {
  return LIBELLES[cle] ?? cle;
}

export function estEnAttente(statut?: string | null): boolean {
  return STATUTS_EN_ATTENTE.has(statut ?? '');
}

/** Date et heure à Madagascar, format court : « 27/12/2026 15:00 ». */
export function dateHeure(date: Date): string {
  return date.toLocaleString('fr-FR', { timeZone: FUSEAU, dateStyle: 'short', timeStyle: 'short' });
}

export interface EtatAffiche {
  statut?: string | null;
  echeance?: string | null;
  maintenant?: Date;
}

/** Libellé d'une mesure absente, dans une cellule : pourquoi elle manque, plutôt qu'un vide. */
export function libelleManquant(etat: EtatAffiche): string {
  const statut = etat.statut ?? '';
  if (statut === 'echec_definitif') return 'Mesure non réalisée';
  if (STATUTS_EN_ATTENTE.has(statut)) {
    if (!etat.echeance) return 'En attente';
    const echeance = new Date(etat.echeance);
    if (echeance.getTime() < (etat.maintenant ?? new Date()).getTime()) return 'En retard';
    const court = echeance.toLocaleString('fr-FR', {
      timeZone: FUSEAU, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    return `Prévue le ${court.replace(', ', ' ')}`;
  }
  return 'Donnée indisponible';
}

/**
 * Ne garde que les métriques réellement absentes. La liste enregistrée peut être en retard sur une valeur :
 * une métrique qui a une valeur n'est jamais présentée comme indisponible.
 */
export function manquantesReelles(cles: string[], valeurs: Record<string, unknown>): string[] {
  return cles.filter((cle) => valeurs[cle] === null || valeurs[cle] === undefined);
}
