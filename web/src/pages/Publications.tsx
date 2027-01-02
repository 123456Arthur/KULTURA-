import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { depuisJours } from '../ui';
import { BoutonFichier, Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';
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
/** Nombre de publications affichées d’un coup : la liste reste fluide, « Afficher plus » ajoute la suite. */
const PAGE_TAILLE = 48;

export default function Publications() {
  const pages = useDonnees<PageCarte[]>('/pages');
  const [page, setPage] = useState('');
  const [format, setFormat] = useState('');
  const [tri, setTri] = useState('date');
  const [jours, setJours] = useState(0);
  const [ouverte, setOuverte] = useState<Publication | null>(null);
  const [du, setDu] = useState('2026-11-01');
  const [au, setAu] = useState('2026-12-31');
  const periodeValide = !du || !au || du <= au;

  // Suite d'adresse d'export : suit la période et la page choisies (le fichier porte les données, sans responsable ni token).
  const suite = useMemo(() => {
    const params = new URLSearchParams();
    if (du) params.set('from', du);
    if (au) params.set('to', au);
    if (page) params.set('page', page);
    return params.toString();
  }, [du, au, page]);

  // Adresse stable : sans cela, chaque rendu relancerait la requête.
  const chemin = useMemo(() => {
    const params = new URLSearchParams();
    if (page) params.set('page', page);
    if (format) params.set('format', format);
    if (jours > 0) params.set('from', depuisJours(jours));
    params.set('tri', tri);
    return `/posts?${params.toString()}`;
  }, [page, format, tri, jours]);

  const posts = useDonnees<(Publication & { total_filtre?: number | string })[]>(chemin);
  const donnees = posts.donnees;
  // Nombre total de publications qui correspondent aux filtres (la liste chargée s'arrête à 2 000).
  const total = donnees && donnees.length > 0 ? Math.max(donnees.length, Number(donnees[0]?.total_filtre ?? donnees.length) || donnees.length) : 0;
  const [affichees, setAffichees] = useState(PAGE_TAILLE);
  const compteur = useRef<HTMLParagraphElement>(null);
  // Un nouveau filtre repart de la première page de résultats.
  useEffect(() => {
    setAffichees(PAGE_TAILLE);
  }, [chemin]);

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

      <section className="carte export" aria-label="Exporter les publications">
        <div>
          <h3 style={{ margin: '0 0 4px' }}>Exporter les publications</h3>
          <p className="discret" style={{ margin: 0 }}>
            Tableau Excel complet : tableau de bord, publications, classement, semaines, mois, jours et heures, abonnés, alertes et notes. Le CSV reste disponible pour un traitement brut, une ligne par publication.
            Page : {page ? (pages.donnees ?? []).find((p) => p.code === page)?.nom ?? page : 'toutes les pages'}.
          </p>
        </div>
        <div className="export-champs">
          <label className="champ">Du
            <input type="date" value={du} max={au || undefined} onChange={(e) => setDu(e.target.value)} />
          </label>
          <label className="champ">Au
            <input type="date" value={au} min={du || undefined} onChange={(e) => setAu(e.target.value)} />
          </label>
        </div>
        {periodeValide ? (
          <div className="ligne-action"><BoutonFichier chemin={`/exports/pilotage.xlsx?${suite}`} nom="pilotage-reseaux.xlsx" libelle="Télécharger le tableau Excel" icone={<FileSpreadsheet />} /><BoutonFichier chemin={`/exports/publications.csv?${suite}`} nom="publications.csv" libelle="CSV" icone={<Download />} secondaire /></div>
        ) : (
          <p className="discret" style={{ margin: 0 }}>La date de fin doit être après la date de début.</p>
        )}
      </section>

      {posts.erreur && <Erreur texte={posts.erreur} />}
      {!donnees && !posts.erreur && <Chargement n={6} />}
      {donnees && donnees.length === 0 && (
        <Vide titre="Aucune publication pour ces filtres">
          Élargis la période ou retire un filtre. Les publications arrivent automatiquement pendant la collecte.
        </Vide>
      )}
      {donnees && donnees.length > 0 && (
        <>
          <p ref={compteur} tabIndex={-1} className="discret" style={{ margin: '0 0 12px' }} aria-live="polite">
            {Math.min(affichees, donnees.length).toLocaleString('fr-FR')} sur {total.toLocaleString('fr-FR')} publication{total > 1 ? 's' : ''}
            {total > donnees.length && ` · les ${donnees.length.toLocaleString('fr-FR')} premières selon le tri sont chargées : précisez la période ou la page pour voir les autres`}
          </p>
          <div className="galerie">
            {donnees.slice(0, affichees).map((p) => <CartePhoto key={p.id} p={p} onOuvrir={() => setOuverte(p)} />)}
          </div>
          {donnees.length > affichees && (
            <div className="ligne-action">
              <button type="button" className="secondaire" onClick={() => {
                  setAffichees((n) => n + PAGE_TAILLE);
                  // Dernier lot : le bouton disparaît, le focus passe au compteur pour que la lecture au clavier ne se perde pas.
                  if (donnees.length <= affichees + PAGE_TAILLE) compteur.current?.focus();
                }}>
                Afficher {Math.min(PAGE_TAILLE, donnees.length - affichees)} de plus · {(donnees.length - affichees).toLocaleString('fr-FR')} restante{donnees.length - affichees > 1 ? 's' : ''}
              </button>
            </div>
          )}
        </>
      )}
      {ouverte && <FenetrePublication p={ouverte} fermer={() => setOuverte(null)} onAjoutee={() => posts.recharger()} onActualisee={() => posts.recharger()} />}
    </>
  );
}
