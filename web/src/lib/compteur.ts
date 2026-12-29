import { useEffect, useRef, useState } from 'react';

/**
 * Compteur qui monte jusqu’à sa cible en quelques dixièmes de seconde.
 * Sans mouvement si l’utilisateur a demandé moins d’animations. Une cible absente (null) reste absente :
 * le compteur n’invente jamais une valeur.
 */
/** Vrai si la personne a demandé moins d’animations : la valeur finale s’affiche alors tout de suite. */
function sansMouvement(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function useCompteur(cible: number | null, duree = 900): number | null {
  const [affiche, setAffiche] = useState<number | null>(() => (cible === null ? null : sansMouvement() ? cible : 0));
  const derniere = useRef(0);

  useEffect(() => {
    if (cible === null) {
      setAffiche(null);
      return;
    }
    const depart = derniere.current;
    const reduit = sansMouvement();
    if (reduit || depart === cible) {
      derniere.current = cible;
      setAffiche(cible);
      return;
    }
    let image = 0;
    const debut = performance.now();
    const pas = (t: number) => {
      const avancement = Math.min(1, (t - debut) / duree);
      const valeur = Math.round(depart + (cible - depart) * (1 - Math.pow(1 - avancement, 3)));
      derniere.current = valeur;
      setAffiche(valeur);
      if (avancement < 1) image = requestAnimationFrame(pas);
    };
    image = requestAnimationFrame(pas);
    return () => cancelAnimationFrame(image);
  }, [cible, duree]);

  return affiche;
}
