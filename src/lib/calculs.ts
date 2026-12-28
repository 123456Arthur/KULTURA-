// Règles de calcul. Aucune valeur manquante n'est remplacée par 0.

export type DenominateurType = 'portee' | 'abonnes';

export interface EngagementResultat {
  engagementRate: number | null;
  denominateurType: DenominateurType | null;
}

/**
 * Taux d'engagement = (likes + commentaires + partages) / abonnés de la page au moment du relevé.
 * Pourquoi pas la portée : la portée lue par Meta (personnes uniques ayant vu le média) est souvent bien plus
 * basse que les réactions, et donnait des taux de 40 % à 150 %. Les abonnés donnent un taux stable, comparable
 * entre publications et entre pages de tailles différentes. La portée reste affichée à titre indicatif.
 * Si une métrique ou les abonnés manquent : null (« Donnée indisponible »).
 */
export function tauxEngagement(
  m: { likes: number | null; comments: number | null; shares: number | null },
  _portee: number | null,
  followersAtCapture: number | null,
): EngagementResultat {
  if (m.likes === null || m.comments === null || m.shares === null) {
    return { engagementRate: null, denominateurType: null };
  }
  if (followersAtCapture === null || followersAtCapture <= 0) {
    return { engagementRate: null, denominateurType: null };
  }
  return {
    engagementRate: (m.likes + m.comments + m.shares) / followersAtCapture,
    denominateurType: 'abonnes',
  };
}

/** Progression vers l'objectif d'abonnés = actuels / cibles × 100 (valeur réelle, non plafonnée). */
export function progressionAbonnes(actuels: number | null, cibles: number): number | null {
  if (actuels === null || cibles <= 0) return null;
  return (actuels / cibles) * 100;
}

export type StatutPage = 'en_avance' | 'dans_les_temps' | 'en_retard' | 'a_completer';

/**
 * Statut selon l'écart entre progression réelle et progression attendue (linéaire entre début et fin).
 * Seuils par défaut : ±5 points.
 */
export function statutObjectif(
  progression: number | null,
  debut: Date | null,
  fin: Date | null,
  maintenant: Date = new Date(),
  seuilPoints = 5,
): StatutPage {
  if (progression === null || !debut || !fin) return 'a_completer';
  const total = fin.getTime() - debut.getTime();
  if (total <= 0) return 'a_completer';
  const ecoule = Math.min(Math.max(maintenant.getTime() - debut.getTime(), 0), total);
  const attendu = (ecoule / total) * 100;
  const ecart = progression - attendu;
  if (ecart >= seuilPoints) return 'en_avance';
  if (ecart <= -seuilPoints) return 'en_retard';
  return 'dans_les_temps';
}

export interface ComposanteScore {
  nom: string;
  max: number;
  /** null = donnée indisponible : la composante n'est pas comptée comme zéro. */
  valeur: number | null;
}

export interface ScoreResultat {
  score: number | null;
  partiel: boolean;
  forts: string[];
  faibles: string[];
}

/**
 * Score sur 100 à partir de composantes. Une composante sans donnée est exclue,
 * et le score est recalculé sur les composantes disponibles (étiqueté « partiel »).
 * Points forts : ≥ 80 % du maximum. Points faibles : ≤ 40 %.
 */
export function scorePage(composantes: ComposanteScore[]): ScoreResultat {
  const disponibles = composantes.filter((c): c is ComposanteScore & { valeur: number } => c.valeur !== null);
  if (disponibles.length === 0) {
    return { score: null, partiel: true, forts: [], faibles: [] };
  }
  const maxDispo = disponibles.reduce((s, c) => s + c.max, 0);
  const obtenu = disponibles.reduce((s, c) => s + Math.min(Math.max(c.valeur, 0), c.max), 0);
  const score = Math.round((obtenu / maxDispo) * 100);

  const forts: string[] = [];
  const faibles: string[] = [];
  for (const c of disponibles) {
    const ratio = Math.min(Math.max(c.valeur, 0), c.max) / c.max;
    if (ratio >= 0.8) forts.push(c.nom);
    else if (ratio <= 0.4) faibles.push(c.nom);
  }
  return { score, partiel: disponibles.length < composantes.length, forts, faibles };
}

/** Valeur relative : valeur / meilleure valeur × max. Retourne null si donnée absente. */
export function scoreRelatif(valeur: number | null, meilleure: number | null, max: number): number | null {
  if (valeur === null || meilleure === null || meilleure <= 0) return null;
  return Math.min(Math.max(valeur, 0) / meilleure, 1) * max;
}
