// Rythme vers l'objectif : UNE seule définition, partagée par tous les écrans, les alertes, les rapports et l'export.
// Rythme requis : abonnés nets à gagner chaque mois, le même nombre chaque mois jusqu'à l'échéance (chemin régulier :
// l'effort n'est pas repoussé à la fin, contrairement à une croissance en pourcentage composé).
// Rythme observé : abonnés nets gagnés sur les 30 derniers jours de relevés (au moins 14 jours d'écart), ramenés à un mois.
// Rythme tenu = observé / requis. Verdict : ≥ 110 % en avance, ≥ 90 % dans le rythme, ≥ 50 % à accélérer, sinon en retard.
// Échéance passée sans cible atteinte : en retard.
import { ajouterJours, joursEntre, type PointAbonnes } from './jours';

export const JOURS_PAR_MOIS = 30.4375;
/** Écart minimal entre deux relevés pour mesurer un rythme. */
export const JOURS_MIN_RYTHME = 14;
/** Un relevé d'abonnés sert pour un jour donné s'il date de 3 jours au plus. */
export const JOURS_MAX_RELEVE = 3;

export type Verdict = 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer';

/** Abonnés nets à gagner par mois, le même nombre chaque mois, pour atteindre la cible à l'échéance.
 *  0 si la cible est atteinte ; null si une donnée manque ou si l'échéance est passée. */
export function gainMensuelRequis(actuel: number | null, cible: number | null, joursRestants: number | null): number | null {
  if (actuel === null || cible === null || joursRestants === null) return null;
  if (actuel >= cible) return 0;
  if (joursRestants <= 0) return null;
  return ((cible - actuel) * JOURS_PAR_MOIS) / joursRestants;
}

/** Abonnés nets gagnés par mois sur les relevés des 30 derniers jours (au moins 14 jours d'écart). Négatif si la page en perd. */
export function gainMensuelObserve(serie: PointAbonnes[]): { gain: number | null; jours: number } {
  const dernier = serie[serie.length - 1];
  if (!dernier) return { gain: null, jours: 0 };
  const debutFenetre = ajouterJours(dernier.jour, -30);
  const premier = serie.find((p) => p.jour >= debutFenetre) ?? null;
  if (!premier) return { gain: null, jours: 0 };
  const jours = joursEntre(premier.jour, dernier.jour);
  if (jours < JOURS_MIN_RYTHME) return { gain: null, jours };
  return { gain: ((dernier.abonnes - premier.abonnes) * JOURS_PAR_MOIS) / jours, jours };
}

export function verdictRythme(requis: number | null, observe: number | null): Verdict {
  if (requis === 0) return 'atteint';
  if (requis === null || observe === null) return 'a_completer';
  const ratio = observe / requis;
  if (ratio >= 1.1) return 'en_avance';
  if (ratio >= 0.9) return 'dans_le_rythme';
  if (ratio >= 0.5) return 'a_accelerer';
  return 'en_retard';
}

/** Verdict complet : cible atteinte, échéance passée (en retard), sinon le rythme tenu. */
export function verdictObjectif(a: {
  actuel: number | null; cible: number | null; joursRestants: number | null; requis: number | null; observe: number | null;
}): Verdict {
  if (a.actuel !== null && a.cible !== null && a.actuel >= a.cible) return 'atteint';
  if (a.actuel !== null && a.cible !== null && a.joursRestants !== null && a.joursRestants <= 0) return 'en_retard';
  return verdictRythme(a.requis, a.observe);
}

/** Part du rythme requis tenue (1 = exactement dans le rythme). Négative si la page perd des abonnés. */
export function partDuRythme(requis: number | null, observe: number | null): number | null {
  if (requis === null || observe === null || requis <= 0) return null;
  return observe / requis;
}

/** Un objectif est en retard quand le rythme tenu est sous 90 % (à accélérer ou en retard). Null si non mesurable. */
export function estEnRetard(verdict: Verdict): boolean | null {
  if (verdict === 'a_completer') return null;
  return verdict === 'a_accelerer' || verdict === 'en_retard';
}

/** Lundi de la semaine d'un jour (AAAA-MM-JJ). */
export function lundiDe(jour: string): string {
  const dow = new Date(`${jour}T00:00:00Z`).getUTCDay();
  return ajouterJours(jour, -((dow + 6) % 7));
}

/** Abonnés à la fin d'un jour : le dernier relevé de ce jour ou d'avant, s'il date de 3 jours au plus. */
export function abonnesAu(serie: PointAbonnes[], jour: string): number | null {
  let trouve: PointAbonnes | null = null;
  for (const p of serie) {
    if (p.jour <= jour && (trouve === null || p.jour >= trouve.jour)) trouve = p;
  }
  if (!trouve || joursEntre(trouve.jour, jour) > JOURS_MAX_RELEVE) return null;
  return trouve.abonnes;
}

/** Abonnés à gagner sur « jours » jours, au rythme régulier qui mène de « depart » à la cible à l'échéance.
 *  0 si la cible est atteinte ; null si une donnée manque ou si l'échéance est passée. */
export function objectifSurJours(depart: number | null, cible: number | null, jourDepart: string, dateCible: string | null, jours: number): number | null {
  if (depart === null || cible === null || !dateCible || depart <= 0 || jours <= 0) return null;
  if (depart >= cible) return 0;
  const restants = joursEntre(jourDepart, dateCible);
  if (restants <= 0) return null;
  return ((cible - depart) * Math.min(jours, restants)) / restants;
}

/** Objectif de la semaine qui commence ce lundi, arrondi : calculé depuis les abonnés de la veille (dimanche), il reste le même
 *  toute la semaine et partout (Programme, Coach, Débrief, alertes). Sans relevé ce dimanche-là, le dernier relevé connu sert. */
export function objectifDeLaSemaine(serie: PointAbonnes[], cible: number | null, dateCible: string | null, lundi: string): number | null {
  const veille = ajouterJours(lundi, -1);
  const depart = abonnesAu(serie, veille) ?? (serie.length > 0 ? (serie[serie.length - 1] as PointAbonnes).abonnes : null);
  const o = objectifSurJours(depart, cible, veille, dateCible, 7);
  return o === null ? null : Math.round(o);
}

/** Les mots du verdict, les mêmes partout (écrans, alertes, rapports). */
export const MOTS_VERDICT: Record<Verdict, string> = {
  atteint: 'Objectif atteint',
  en_avance: 'En avance sur le rythme',
  dans_le_rythme: 'Dans le rythme',
  a_accelerer: 'Rythme à accélérer',
  en_retard: 'En retard sur le rythme',
  a_completer: 'À compléter',
};
