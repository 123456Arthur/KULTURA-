// Rattrapage à la visite : ouvrir le tableau de bord réveille le service gratuit. Si la dernière passe réussie
// date de plus d'une heure, une passe démarre tout de suite. C'est un filet de sécurité gratuit : le planificateur
// (GitHub Actions, puis un planificateur externe) reste la source principale de la collecte.

/** Au-delà de cette durée sans passe réussie, une visite déclenche une passe. */
export const DELAI_RATTRAPAGE_MS = 60 * 60 * 1000;
/** Entre deux déclenchements depuis les visites, on attend ce délai (évite les rafales si une passe échoue). */
export const DELAI_ENTRE_TENTATIVES_MS = 15 * 60 * 1000;

export type SituationRattrapage = {
  derniereReussie: Date | null;
  /** Instant (ms) du dernier déclenchement depuis une visite ; 0 si jamais. */
  derniereTentative: number;
  maintenant: number;
  enCours: boolean;
};

/** Fonction pure : faut-il lancer une passe maintenant, suite à une visite ? */
export function doitLancerRattrapage(s: SituationRattrapage): boolean {
  if (s.enCours) return false;
  if (s.maintenant - s.derniereTentative < DELAI_ENTRE_TENTATIVES_MS) return false;
  if (!s.derniereReussie || Number.isNaN(s.derniereReussie.getTime())) return true;
  return s.maintenant - s.derniereReussie.getTime() >= DELAI_RATTRAPAGE_MS;
}
