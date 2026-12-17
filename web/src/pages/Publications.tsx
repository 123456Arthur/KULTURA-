import { useMemo, useState } from 'react';
import { depuisJours } from '../ui';
import { Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';
import { CartePhoto, FenetrePublication, type Publication } from '../Galerie';
import type { PageCarte } from '../CartePage';

const FORMATS = ['photo', 'vidéo', 'carrousel', 'lien'];
const TRIS: { valeur: string; libelle: string }[] = [
  { valeur: 'date', libelle: 'Plus récentes' },
  { valeur: 'engagement', libelle: 'Meilleur engagement' },
  { valeur: 'portee', libelle: 'Plus grande portée' },
  { valeur: 'likes', libelle: 'Plus de j’aime' },
];
const FENETRES: { jours: number; libelle: string }[] = [
  { jours: 7, libelle: '7 derniers jours' },
  { jours: 30, libelle: '30 derniers jours' },
  { jours: 90, libelle: '90 derniers jours' },
  { jours: 0, libelle: 'Tout' },
];

export default function Publications() {
  const pages = useDonnees<PageCarte[]>('/pages');
  const [page, setPage] = useState('');
  const [format, setFormat] = useState('');
  const [tri, setTri] = useState('date');
  const [jours, setJours] = useState(30);
  const [ouverte, setOuverte] = useState<Publication | null>(null);

  // Adresse stable : sans cela, chaque rendu relancerait la requête.
  const chemin = useMemo(() => {
    const params = new URLSearchParams();
    if (page) params.set('page', page);
    if (format) params.set('format', format);
    if (jours > 0) params.set('from', depuisJours(jours));
    params.set('tri', tri);
    return `/posts?${params.toString()}`;
  }, [page, format, tri, jours]);

  const posts = useDonnees<Publication[]>(chemin);
  const donnees = posts.donnees;

  return (
    <>
      <Entete
        eyebrow="Publications"
        titre="Toutes les publications"
        sous="Photos, dates, liens et chiffres. Une publication s’ouvre en grand pour voir ses détails."
      />
      <div className="filtres">
        <select aria-label="Page" value={page} onChange={(e) => setPage(e.target.value)} style={{ width: 'auto', minWidth: 200 }}>
          <option value="">Toutes les pages</option>
          {(pages.donnees ?? []).map((p) => <option key={p.code} value={p.code}>{p.nom}</option>)}
        </select>
        <select aria-label="Format" value={format} onChange={(e) => setFormat(e.target.value)} style={{ width: 'auto', minWidth: 160 }}>
          <option value="">Tous les formats</option>
          {FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select aria-label="Tri" value={tri} onChange={(e) => setTri(e.target.value)} style={{ width: 'auto', minWidth: 190 }}>
          {TRIS.map((t) => <option key={t.valeur} value={t.valeur}>{t.libelle}</option>)}
        </select>
      </div>
      <div className="filtres" role="group" aria-label="Période">
        {FENETRES.map((f) => (
          <button key={f.jours} type="button" className={`chip${jours === f.jours ? ' actif' : ''}`} onClick={() => setJours(f.jours)}>
            {f.libelle}
          </button>
        ))}
      </div>

      {posts.erreur && <Erreur texte={posts.erreur} />}
      {!donnees && !posts.erreur && <Chargement n={6} />}
      {donnees && donnees.length === 0 && (
        <Vide titre="Aucune publication pour ces filtres">
          Élargis la période ou retire un filtre. Les publications arrivent automatiquement pendant la collecte.
        </Vide>
      )}
      {donnees && donnees.length > 0 && (
        <div className="galerie">
          {donnees.map((p) => <CartePhoto key={p.id} p={p} onOuvrir={() => setOuverte(p)} />)}
        </div>
      )}
      {ouverte && <FenetrePublication p={ouverte} fermer={() => setOuverte(null)} />}
    </>
  );
}
