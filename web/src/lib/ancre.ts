// Lien vers une partie d'un écran (#ancre) : une fois le contenu chargé, l'écran défile jusqu'à elle et la signale.
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export function useAncre(pret: boolean): void {
  const { hash } = useLocation();
  useEffect(() => {
    if (!pret || !hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!el) return;
    const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const image = requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: reduit ? 'auto' : 'smooth', block: 'start' });
      el.classList.add('ancre-visee');
    });
    const fin = window.setTimeout(() => el.classList.remove('ancre-visee'), 2400);
    return () => { cancelAnimationFrame(image); window.clearTimeout(fin); el.classList.remove('ancre-visee'); };
  }, [pret, hash]);
}
