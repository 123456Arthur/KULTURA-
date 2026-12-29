// Rattrapage en tranches : une passe enchaîne les lots de photos et de portées tant qu'il reste du travail
// et que l'échéance n'est pas atteinte. Le lot est passé en paramètre : ces fonctions ne touchent ni à la base
// ni à Meta, elles se testent donc sans réseau.
import type { ResultatMedias } from './medias';
import type { ResultatReprise } from './insights';

/** Deux lots de suite sans aucune réussite : il ne reste rien à copier, ou tout échoue. */
const LOTS_SANS_REUSSITE_AVANT_ARRET = 2;

/** Copie les photos lot après lot jusqu'à l'échéance. Un lot isolé en échec n'arrête pas la vidange. */
export async function vidangerPhotos(
  finMs: number,
  lot: () => Promise<ResultatMedias>,
  maintenant: () => number = Date.now,
): Promise<ResultatMedias> {
  const total: ResultatMedias = { pages: 0, publications: 0, erreurs: 0 };
  let lotsSansReussite = 0;
  while (maintenant() < finMs) {
    const resultat = await lot();
    total.pages += resultat.pages;
    total.publications += resultat.publications;
    total.erreurs += resultat.erreurs;
    lotsSansReussite = resultat.pages + resultat.publications === 0 ? lotsSansReussite + 1 : 0;
    if (lotsSansReussite >= LOTS_SANS_REUSSITE_AVANT_ARRET) break;
  }
  return total;
}

/** Reprend les portées et vues lot après lot. S'arrête dès que Meta signale une limite ou qu'il ne reste rien. */
export async function vidangerReprises(
  finMs: number,
  lot: () => Promise<ResultatReprise>,
  maintenant: () => number = Date.now,
): Promise<ResultatReprise> {
  const total: ResultatReprise = { examinees: 0, completees: 0, interrompue_par_meta: false };
  while (maintenant() < finMs) {
    const resultat = await lot();
    total.examinees += resultat.examinees;
    total.completees += resultat.completees;
    if (resultat.interrompue_par_meta) {
      total.interrompue_par_meta = true;
      break;
    }
    if (resultat.examinees === 0) break;
  }
  return total;
}

/** Traite les éléments par groupes de `simultanes` tâches lancées en même temps. Renvoie la somme des résultats. */
export async function traiterParGroupes<T>(
  elements: readonly T[],
  simultanes: number,
  traiter: (element: T) => Promise<number>,
): Promise<number> {
  const taille = Math.max(1, Math.floor(simultanes));
  let total = 0;
  for (let i = 0; i < elements.length; i += taille) {
    const valeurs = await Promise.all(elements.slice(i, i + taille).map((element) => traiter(element)));
    total += valeurs.reduce((somme, valeur) => somme + valeur, 0);
  }
  return total;
}
