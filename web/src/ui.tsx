// Éléments communs du site : photos avec repli, avatars, statuts, progression, états vides.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { ImageOff, Sparkles } from 'lucide-react';
import { api, A_COMPLETER, INDISPONIBLE, STATUT_LIBELLE } from './api';

/** Couleurs propres à chaque page (utilisées quand aucune photo n'est disponible). */
const PALETTES: Record<string, [string, string]> = {
  'tetik-asako': ['#6d5cff', '#a78bfa'],
  'fanilon-mpandraharaha': ['#f59e0b', '#fb7185'],
  'leadership-training-institute': ['#0ea5e9', '#2563eb'],
  'tanana-art-gallery': ['#ec4899', '#8b5cf6'],
  'tsidika': ['#10b981', '#14b8a6'],
  'tatitra': ['#38bdf8', '#6366f1'],
  'natiora-kely': ['#84cc16', '#22c55e'],
};

export function palette(code: string): CSSProperties {
  const [c1, c2] = PALETTES[code] ?? ['#6d5cff', '#5eead4'];
  const variables: Record<string, string> = { '--c1': c1, '--c2': c2 };
  return variables as CSSProperties;
}

/** Charge une ressource de l'API. Une nouvelle adresse relance le chargement. */
export function useDonnees<T>(chemin: string | null) {
  const [donnees, setDonnees] = useState<T | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (chemin === null) return;
    let actif = true;
    setErreur(null);
    api<T>(chemin)
      .then((d) => { if (actif) setDonnees(d); })
      .catch((e) => { if (actif) setErreur((e as Error).message); });
    return () => { actif = false; };
  }, [chemin, version]);

  return { donnees, erreur, recharger: () => setVersion((v) => v + 1) };
}

/** Photo, ou dégradé aux couleurs de la page si la photo n'est pas (encore) disponible. */
export function Photo({ src, code, className = '', children }: {
  src: string | null | undefined; code: string; className?: string; children?: ReactNode;
}) {
  const [echec, setEchec] = useState(false);
  useEffect(() => setEchec(false), [src]);
  const avecImage = Boolean(src) && !echec;
  return (
    <div className={`fond ${className}`.trim()} style={palette(code)}>
      {avecImage ? (
        <img src={src ?? undefined} alt="" loading="lazy" onError={() => setEchec(true)} />
      ) : (
        <div className="sans-photo"><ImageOff /><span>Photo à venir</span></div>
      )}
      {children}
    </div>
  );
}

export function Avatar({ code, nom, src, grand = false }: {
  code: string; nom: string; src: string | null | undefined; grand?: boolean;
}) {
  const [echec, setEchec] = useState(false);
  useEffect(() => setEchec(false), [src]);
  const initiales = nom.split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m.charAt(0)).join('').toUpperCase();
  return (
    <div className={`avatar${grand ? ' avatar-grand' : ''}`} style={palette(code)}>
      {src && !echec ? <img src={src} alt="" onError={() => setEchec(true)} /> : <span>{initiales}</span>}
    </div>
  );
}

export function Statut({ valeur }: { valeur: string | null | undefined }) {
  const cle = valeur && STATUT_LIBELLE[valeur] ? valeur : 'a_completer';
  return <span className={`badge ${cle}`}>{STATUT_LIBELLE[cle]}</span>;
}

export function Barre({ valeur }: { valeur: number | null | undefined }) {
  if (valeur === null || valeur === undefined) {
    return <div className="barre vide"><span style={{ width: '0%' }} /></div>;
  }
  return <div className="barre"><span style={{ width: `${Math.min(Math.max(valeur, 0), 100)}%` }} /></div>;
}

export function Kpi({ libelle, valeur, detail }: { libelle: string; valeur: string | null; detail?: string }) {
  const indisponible = valeur === null || valeur === INDISPONIBLE;
  return (
    <div className="carte kpi">
      <div className="libelle">{libelle}</div>
      <div className={`valeur${indisponible ? ' indisponible' : ''}`}>{valeur ?? INDISPONIBLE}</div>
      {detail && <div className="detail">{detail}</div>}
    </div>
  );
}

export function Vide({ icone, titre, children }: { icone?: ReactNode; titre: string; children?: ReactNode }) {
  return (
    <div className="vide">
      <div className="rond">{icone ?? <Sparkles />}</div>
      <strong>{titre}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Entete({ eyebrow, titre, sous, children }: {
  eyebrow?: string; titre: string; sous?: string; children?: ReactNode;
}) {
  return (
    <header className="entete">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{titre}</h1>
        {sous && <p className="sous-titre">{sous}</p>}
      </div>
      {children}
    </header>
  );
}

export function Chargement({ n = 3 }: { n?: number }) {
  return (
    <div className="grille">
      {Array.from({ length: n }, (_, i) => <div key={i} className="squelette" />)}
    </div>
  );
}

export function Erreur({ texte }: { texte: string }) {
  return <p className="erreur">{texte}</p>;
}

/** Date de début d'une fenêtre glissante, en ISO UTC. */
export function depuisJours(jours: number): string {
  return new Date(Date.now() - jours * 86400_000).toISOString();
}

export { A_COMPLETER, INDISPONIBLE };
