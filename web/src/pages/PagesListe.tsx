import { useMemo, useState } from 'react';
import { CartePage, type PageCarte, type ResumePage } from '../CartePage';
import { Chargement, Entete, Erreur, Vide, depuisJours, useDonnees } from '../ui';

type Filtre = 'toutes' | 'actives' | 'attente';

const LIBELLES: Record<Filtre, string> = {
  toutes: 'Toutes',
  actives: 'Collecte active',
  attente: 'En attente d’accès',
};

export default function PagesListe() {
  const pages = useDonnees<PageCarte[]>('/pages');
  // Engagement et note sur 100 des 30 derniers jours : les mêmes chiffres que le tableau de bord.
  // Adresse calculée une fois : depuisJours donne l'heure exacte, qui changerait à chaque affichage et relancerait la requête sans fin.
  const cheminResume = useMemo(() => `/dashboard/global?from=${encodeURIComponent(depuisJours(30))}`, []);
  const resume = useDonnees<{ pages: ({ code: string } & ResumePage)[] }>(cheminResume);
  const parCode = new Map((resume.donnees?.pages ?? []).map((r) => [r.code, r] as const));
  const [filtre, setFiltre] = useState<Filtre>('toutes');

  const liste = pages.donnees ?? [];
  const visibles = liste.filter((p) => {
    if (filtre === 'actives') return p.statut === 'actif';
    if (filtre === 'attente') return p.statut !== 'actif';
    return true;
  });

  return (
    <>
      <Entete
        eyebrow="Fiches"
        titre="Pages suivies"
        sous={`${liste.length} pages. Chaque fiche détaille l’objectif, la progression et les publications. Engagement et note : 30 derniers jours.`}
      />
      <div className="filtres" role="group" aria-label="Accès">
        {(Object.keys(LIBELLES) as Filtre[]).map((f) => (
          <button key={f} type="button" className={`chip${filtre === f ? ' actif' : ''}`} onClick={() => setFiltre(f)}>
            {LIBELLES[f]}
          </button>
        ))}
      </div>
      {pages.erreur && <Erreur texte={pages.erreur} />}
      {!pages.donnees && !pages.erreur && <Chargement n={4} />}
      {pages.donnees && visibles.length > 0 && (
        <div className="grille">
          {visibles.map((p) => <CartePage key={p.code} p={p} r={parCode.get(p.code)} />)}
        </div>
      )}
      {pages.donnees && visibles.length === 0 && <Vide titre="Aucune page dans ce filtre" />}
    </>
  );
}
