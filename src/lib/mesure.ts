// Libellés des mesures d'une publication (Excel, CSV). Une mesure absente n'est jamais affichée comme un zéro.
import { FUSEAU } from './exports';

/** Statuts de capture : la mesure n'est pas encore prise (elle l'est 36 h après la publication). */
export const STATUTS_EN_ATTENTE = new Set(['planifiee', 'en_cours', 'en_retry']);

export const STATUT_CAPTURE_FR: Record<string, string> = {
  planifiee: 'Planifiée',
  en_cours: 'En cours',
  capturee: 'Capturée',
  capturee_en_retard: 'Capturée en retard',
  en_retry: 'Nouvelle tentative',
  echec_definitif: 'Échec définitif',
  importee: 'Importée',
};

const LIBELLES_METRIQUES: Record<string, string> = {
  likes: 'J’aime',
  comments: 'Commentaires',
  shares: 'Partages',
  views: 'Vues',
  reach: 'Portée',
  impressions: 'Impressions',
  engagement_rate: 'Taux d’engagement',
  followers_at_capture: 'Abonnés à la capture',
};

/** Nom français d'une métrique (jamais la clé technique). */
export function libelleMetrique(cle: string): string {
  return LIBELLES_METRIQUES[cle] ?? cle;
}

/** Date et heure à Madagascar, format court : « 27/12/2026 15:00 ». */
export function dateHeureMada(date: Date): string {
  return date.toLocaleString('fr-FR', { timeZone: FUSEAU, dateStyle: 'short', timeStyle: 'short' });
}

/** Date courte à Madagascar, pour une cellule : « 27/12 15:00 ». */
export function dateCourteMada(date: Date): string {
  return date
    .toLocaleString('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    .replace(', ', ' ');
}

export interface EtatPublication {
  statut: string;
  echeance: Date | null;
  maintenant: Date;
}

/**
 * Libellé d'une mesure absente, dans une cellule : pourquoi elle manque, plutôt qu'un vide.
 * Les vues, la portée et les impressions ne sont pas fournies par Meta pour toutes les publications :
 * elles gardent « Donnée indisponible », et la colonne « Métriques indisponibles » le précise.
 */
export function libelleManquant(etat: EtatPublication): string {
  if (etat.statut === 'echec_definitif') return 'Mesure non réalisée';
  if (STATUTS_EN_ATTENTE.has(etat.statut)) {
    if (!etat.echeance) return 'En attente';
    if (etat.echeance.getTime() < etat.maintenant.getTime()) return 'En retard';
    return `Prévue le ${dateCourteMada(etat.echeance)}`;
  }
  return 'Donnée indisponible';
}

/** Texte de la colonne « Métriques indisponibles ». */
export function texteIndisponibles(cles: string[], etat: EtatPublication): string {
  if (cles.length > 0) return cles.map(libelleMetrique).join(', ');
  if (STATUTS_EN_ATTENTE.has(etat.statut)) {
    return etat.echeance ? `En attente de mesure, prévue le ${dateHeureMada(etat.echeance)}` : 'En attente de mesure';
  }
  return 'Aucune';
}

/**
 * Ne garde que les métriques réellement absentes. La liste enregistrée peut être en retard sur une valeur :
 * une métrique qui a une valeur n'est jamais présentée comme indisponible.
 */
export function manquantesReelles(cles: string[], valeurs: Record<string, unknown>): string[] {
  return cles.filter((cle) => valeurs[cle] === null || valeurs[cle] === undefined);
}
