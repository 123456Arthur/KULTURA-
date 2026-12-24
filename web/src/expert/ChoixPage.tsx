// Sélecteur de page pour les écrans de pilotage. Les pages viennent de l’API ;
// par défaut, la première page dont l’accès est configuré est choisie.
import { useState } from 'react';
import { palette, useDonnees } from '../ui';

export type PageLigne = { code: string; nom: string; acces_configure?: boolean };

export function useChoixPage() {
  const pages = useDonnees<PageLigne[]>('/pages');
  const [choisi, setChoisi] = useState<string | null>(null);
  const liste = pages.donnees ?? [];
  const code =
    choisi !== null && liste.some((p) => p.code === choisi)
      ? choisi
      : liste.find((p) => p.acces_configure)?.code ?? liste[0]?.code ?? null;
  return { pages, liste, code, choisir: setChoisi };
}

export function ChoixPage({ liste, code, onChoisir }: {
  liste: PageLigne[];
  code: string | null;
  onChoisir: (code: string) => void;
}) {
  if (liste.length === 0) return null;
  return (
    <div className="choix-pages" role="group" aria-label="Choisir la page">
      {liste.map((p) => {
        const actif = p.code === code;
        return (
          <button
            key={p.code}
            type="button"
            className={`choix-page${actif ? ' actif' : ''}`}
            aria-pressed={actif}
            onClick={() => onChoisir(p.code)}
          >
            <span className="choix-pastille" style={palette(p.code)} aria-hidden="true" />
            {p.nom}
          </button>
        );
      })}
    </div>
  );
}
