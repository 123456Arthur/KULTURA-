/** Libellés des types d’alerte, partagés par l’écran Alertes et le tableau de bord, sans charger tout l’écran Alertes. */
export const LIBELLES: Record<string, string> = {
  capture_tardive: 'Publication détectée tard',
  erreur_permission: 'Accès Meta refusé',
  collecte_echouee: 'Collecte échouée',
  collecte_en_retry: 'Nouvelle tentative de collecte',
  donnee_indisponible: 'Donnée indisponible',
  collecte_arretee: 'Collecte arrêtée',
  base_expiration: 'Base de données à migrer',
  base_pleine: 'Base de données presque pleine',
  page_silencieuse: 'Page sans publication récente',
  objectif_en_retard: 'Objectif en retard',
  publication_forte: 'Publication qui a fortement marché',
};
