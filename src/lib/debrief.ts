// Débrief de la semaine : ce que chaque page a gagné, comparé à l'objectif de la semaine, et ce qui a marché.
// Fonctions pures, sans base de données : testées unitairement. Une donnée manquante reste null (« À compléter »).
import { ajouterJours, joursEntre, type PointAbonnes } from './jours';
import { abonnesAu, lundiDe, objectifSurJours } from './rythme';

export { abonnesAu, lundiDe, objectifSurJours };

export type PublicationDebrief = {
  id: string;
  jour: string; // AAAA-MM-JJ, heure de Madagascar
  heure: number;
  format: string | null;
  /** Réactions + commentaires ; null si la publication n'est pas encore mesurée. */
  score: number | null;
  partages: number | null;
  accroche: string | null;
  lien: string | null;
  aPhoto: boolean;
  publieeAt: string;
};

export type VerdictSemaine = 'gagnee' | 'moitie' | 'perdue' | 'atteint' | 'a_completer';

const REGEX_VIDEO = /vid[ée]o|reel/i;
const REGEX_ALBUM = /carrousel|album/i;

export function verdictSemaine(gain: number | null, objectif: number | null): VerdictSemaine {
  if (objectif === 0) return 'atteint';
  if (gain === null || objectif === null) return 'a_completer';
  const r = gain / objectif;
  if (r >= 1) return 'gagnee';
  if (r >= 0.5) return 'moitie';
  return 'perdue';
}

function mediane(v: number[]): number | null {
  if (v.length === 0) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

export type ResultatSemaine = {
  lundi: string;
  dimanche: string;
  /** Semaine pas encore finie : les chiffres s'arrêtent à aujourd'hui et l'objectif est ramené aux jours écoulés. */
  enCours: boolean;
  joursComptes: number;
  depart: number | null;
  arrivee: number | null;
  gain: number | null;
  objectif: number | null;
  ratio: number | null;
  verdict: VerdictSemaine;
};

/** Abonnés gagnés sur une semaine, comparés à l'objectif de la semaine.
 *  objectifFixe : l'objectif du programme fixé de cette semaine, s'il existe (le même chiffre que l'écran Programme). */
export function resultatSemaine(
  serie: PointAbonnes[], cible: number | null, dateCible: string | null, lundi: string, aujourdHui: string, objectifFixe: number | null = null,
): ResultatSemaine {
  const dimanche = ajouterJours(lundi, 6);
  // Le dimanche, la semaine n'est pas finie : elle reste « en cours » jusqu'au lundi.
  const enCours = aujourdHui >= lundi && aujourdHui <= dimanche;
  const fin = enCours ? aujourdHui : dimanche;
  const veille = ajouterJours(lundi, -1);
  const joursComptes = Math.max(0, joursEntre(veille, fin));
  const depart = abonnesAu(serie, veille);
  const arrivee = abonnesAu(serie, fin);
  const gain = depart !== null && arrivee !== null ? arrivee - depart : null;
  const objectif = objectifFixe !== null && objectifFixe >= 0
    ? (objectifFixe * Math.min(7, joursComptes)) / 7
    : objectifSurJours(depart, cible, veille, dateCible, joursComptes);
  const arrondi = objectif === null ? null : Math.round(objectif);
  return {
    lundi, dimanche, enCours, joursComptes, depart, arrivee, gain,
    objectif: arrondi,
    // Le verdict et le pourcentage se calculent sur l'objectif affiché (arrondi) : +41 pour +41 = semaine tenue.
    ratio: gain !== null && arrondi !== null && arrondi > 0 ? gain / arrondi : null,
    verdict: verdictSemaine(gain, arrondi),
  };
}

export type BilanPublications = {
  total: number;
  reels: number;
  albums: number;
  liens: number;
  mesurees: number;
  partages: number | null;
  partagesConnus: number;
  medianeSemaine: number | null;
  medianeReference: number | null;
  meilleure: (PublicationDebrief & { fois: number | null }) | null;
};

/** Publications de la semaine : volume, formats, partages, et la meilleure, comparée à la médiane habituelle de la page. */
export function bilanPublications(semaine: PublicationDebrief[], medianeReference: number | null): BilanPublications {
  const mesurees = semaine.filter((p) => p.score !== null);
  const avecPartages = semaine.filter((p) => p.partages !== null);
  const meilleure = [...mesurees].sort((a, b) => (b.score as number) - (a.score as number) || a.publieeAt.localeCompare(b.publieeAt))[0] ?? null;
  return {
    total: semaine.length,
    reels: semaine.filter((p) => REGEX_VIDEO.test(p.format ?? '')).length,
    albums: semaine.filter((p) => REGEX_ALBUM.test(p.format ?? '')).length,
    liens: semaine.filter((p) => p.format === 'lien').length,
    mesurees: mesurees.length,
    partages: avecPartages.length > 0 ? avecPartages.reduce((s, p) => s + (p.partages as number), 0) : null,
    partagesConnus: avecPartages.length,
    medianeSemaine: mediane(mesurees.map((p) => p.score as number)),
    medianeReference,
    meilleure: meilleure
      ? { ...meilleure, fois: medianeReference !== null && medianeReference > 0 ? (meilleure.score as number) / medianeReference : null }
      : null,
  };
}

/** Les semaines complètes avant une semaine donnée, la plus ancienne d'abord. */
export function historiqueSemaines(
  serie: PointAbonnes[], cible: number | null, dateCible: string | null, lundi: string, n: number, aujourdHui: string,
  objectifsFixes: Map<string, number> = new Map(),
): ResultatSemaine[] {
  return Array.from({ length: n }, (_, i) => {
    const l = ajouterJours(lundi, -7 * (n - i));
    return resultatSemaine(serie, cible, dateCible, l, aujourdHui, objectifsFixes.get(l) ?? null);
  });
}

/** Semaines proposées au choix : la semaine en cours et les n semaines complètes précédentes, la plus récente d'abord. */
export function semainesAuChoix(aujourdHui: string, n: number): string[] {
  const courant = lundiDe(aujourdHui);
  return Array.from({ length: n + 1 }, (_, i) => ajouterJours(courant, -7 * i));
}

/** « 13 h 05 » à partir d'un nombre de minutes depuis minuit. */
function heureMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}

/** Créneaux du jour marqués « fait » quand une publication de la page est parue à moins de « tolerance » minutes
 *  de l'heure prévue (chaque publication ne compte qu'une fois). Les créneaux à heure libre prennent les publications restantes.
 *  publications : minutes depuis minuit (heure de Madagascar) des publications du jour. */
export function marquerCreneauxFaits<T extends { heure: number | null }>(
  creneaux: T[], publications: number[], tolerance = 90,
): (T & { fait: boolean; publieA: string | null })[] {
  const libres = [...publications].sort((a, b) => a - b);
  const utilisee = new Set<number>();
  const resultat = creneaux.map((c) => ({ ...c, fait: false, publieA: null as string | null }));
  for (const c of resultat) {
    if (c.heure === null) continue;
    let meilleur = -1;
    let ecart = Infinity;
    libres.forEach((m, i) => {
      if (utilisee.has(i)) return;
      const e = Math.abs(m - (c.heure as number) * 60);
      if (e <= tolerance && e < ecart) { ecart = e; meilleur = i; }
    });
    if (meilleur >= 0) { utilisee.add(meilleur); c.fait = true; c.publieA = heureMinutes(libres[meilleur] as number); }
  }
  for (const c of resultat) {
    if (c.heure !== null) continue;
    const i = libres.findIndex((_, k) => !utilisee.has(k));
    if (i >= 0) { utilisee.add(i); c.fait = true; c.publieA = heureMinutes(libres[i] as number); }
  }
  return resultat;
}
