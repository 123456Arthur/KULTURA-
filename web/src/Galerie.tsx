// Publications : carte photo en grand et fenêtre de détail (photo, chiffres, lien).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, ExternalLink, Heart, ImageOff, MessageCircle, Play, Share2, X } from 'lucide-react';
import './chiffres-publication.css';
import { A_COMPLETER, INDISPONIBLE, dateLocale, nombre, tauxEng } from './api';
import { NON_FOURNIES_PAR_META, dateHeure, estEnAttente, libelleManquant, libelleMetrique, manquantesReelles } from './lib/mesure';
import { palette, useDonnees } from './ui';
import { AjoutPhoto, peutEditer } from './photos';
import { AnalysePublication } from './AnalysePublication';
import { EvolutionPublication } from './Evolution';

export type Publication = {
  id: string;
  published_at: string;
  permalink: string | null;
  caption?: string | null;
  format: string | null;
  page_code?: string;
  page_nom: string;
  a_photo: boolean;
  media_url?: string | null;
  interactions?: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views?: number | null;
  reach: number | null;
  engagement_rate: string | number | null;
  donnees_indisponibles?: string[] | null;
  capture_status?: string;
  capture_due_at?: string | null;
  explication?: string;
};

/** Adresse de l'image d'une publication : toujours la copie stockée sur le serveur. Le lien Facebook d'origine n'est jamais affiché : il expire et il charge des ressources tierces. */
export function sourceImage(p: { id: string; a_photo: boolean }, version = 0): string | null {
  return p.a_photo ? `/api/medias/posts/${p.id}${version ? `?v=${version}` : ''}` : null;
}

/** Libellé d’une publication sans image : « Photo à venir » quand une copie est attendue, « Pas de photo » pour un texte seul. */
export function libelleSansPhoto(p: { a_photo: boolean; media_url?: string | null }): string {
  if (p.a_photo) return 'Photo indisponible';
  return p.media_url ? 'Photo à venir' : 'Pas de photo';
}

/** Image avec repli : une copie qui ne s’affiche plus donne « Photo indisponible », jamais une image cassée. */
export function ImagePublication({ src, alt = '', code, sansImage = 'Photo indisponible' }: { src: string | null; alt?: string; code?: string; sansImage?: string }) {
  const [echec, setEchec] = useState(false);
  useEffect(() => setEchec(false), [src]);
  if (!src || echec) {
    return (
      <div className="sans-image" style={code ? palette(code) : undefined}>
        <ImageOff /><span>{src ? 'Photo indisponible' : sansImage}</span>
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setEchec(true)} />;
}

function Engagement({ valeur }: { valeur: string | number | null }) {
  return valeur === null ? null : <span className="pastille engagement">{tauxEng(valeur)}</span>;
}

/** Chiffres principaux, visibles directement sur la carte (ordinateur et téléphone). Absent = tiret, jamais 0. */
const CHIFFRES_CARTE: { cle: 'likes' | 'comments' | 'shares' | 'views'; libelle: string; icone: typeof Heart }[] = [
  { cle: 'likes', libelle: 'J’aime', icone: Heart },
  { cle: 'comments', libelle: 'Commentaires', icone: MessageCircle },
  { cle: 'shares', libelle: 'Partages', icone: Share2 },
  { cle: 'views', libelle: 'Vues', icone: Eye },
];

function MiniChiffres({ p }: { p: Publication }) {
  const attente = estEnAttente(p.capture_status);
  return (
    <div className="mini-chiffres" role="group" aria-label="Chiffres de la publication">
      {CHIFFRES_CARTE.map(({ cle, libelle, icone: Icone }) => {
        const valeur = p[cle];
        const absent = valeur == null;
        return (
          <span
            key={cle}
            className={`mini-chiffre${absent ? ' indisponible' : ''}`}
            title={absent ? `${libelle} : ${attente ? A_COMPLETER : INDISPONIBLE}` : `${libelle} : ${nombre(valeur)}`}
          >
            <Icone aria-hidden="true" />
            <b>{absent ? '—' : nombre(valeur)}</b>
          </span>
        );
      })}
    </div>
  );
}

export function CartePhoto({ p, rang, onOuvrir }: { p: Publication; rang?: number; onOuvrir: () => void }) {
  return (
    <button type="button" className="photo" onClick={onOuvrir} aria-label={`Ouvrir la publication de ${p.page_nom}`}>
      <ImagePublication src={sourceImage(p)} code={p.page_code} sansImage={libelleSansPhoto(p)} />
      <div className="voile" />
      {p.format === 'vidéo' && <span className="lecture" aria-hidden="true"><Play /></span>}
      <div className="infos">
        <div className="pastilles">
          {rang !== undefined && <span className="pastille tendance">#{rang}</span>}
          <span className="pastille">{p.format ?? A_COMPLETER}</span>
          <Engagement valeur={p.engagement_rate} />
          {p.engagement_rate == null && estEnAttente(p.capture_status) && (
            <span className="pastille">{libelleManquant({ statut: p.capture_status, echeance: p.capture_due_at })}</span>
          )}
        </div>
        <div className="date">{p.page_nom} · {dateLocale(p.published_at)}</div>
        <div className="legende">{p.caption ?? 'Publication sans texte'}</div>
        <MiniChiffres p={p} />
      </div>
    </button>
  );
}

export function FenetrePublication({ p: publicationOuverte, fermer, onAjoutee, onActualisee }: {
  p: Publication;
  fermer: () => void;
  onAjoutee?: () => void;
  onActualisee?: () => void;
}) {
  // Les chiffres suivent les actualisations faites dans cette fenêtre, sans attendre le rechargement de la liste.
  const [p, setP] = useState<Publication>(publicationOuverte);
  useEffect(() => setP(publicationOuverte), [publicationOuverte]);
  const [versionAnalyse, setVersionAnalyse] = useState(0);
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [fermer]);

  const moi = useDonnees<{ role: string }>('/me');
  const [captee, setCaptee] = useState(false);
  const [version, setVersion] = useState(0);
  const aPhoto = p.a_photo || captee;

  const etat = { statut: p.capture_status, echeance: p.capture_due_at, maintenant: new Date() };
  const enAttente = estEnAttente(p.capture_status);
  const chiffres: [string, string, number | null | undefined][] = [
    ['likes', 'J’aime', p.likes],
    ['comments', 'Commentaires', p.comments],
    ['shares', 'Partages', p.shares],
    ['reach', 'Portée', p.reach],
    ['views', 'Vues', p.views],
  ];
  const indisponibles = manquantesReelles(p.donnees_indisponibles ?? [], {
    likes: p.likes, comments: p.comments, shares: p.shares, views: p.views, reach: p.reach,
    engagement_rate: p.engagement_rate,
  });

  // Rattachée à <body> : sans cela, la fenêtre se centre dans la zone de contenu
  // (les ancêtres animés ou filtrés changent le repère du position: fixed).
  return createPortal(
    <div className="voile-modal" role="dialog" aria-modal="true" aria-label="Détail de la publication" onClick={fermer}>
      <div className="modal-wrap" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="secondaire fermer" onClick={fermer} aria-label="Fermer">
          <X />
        </button>
        <div className="modal">
          <div className="image">
            {p.format === 'vidéo' && p.permalink ? (
              <iframe
                src={`https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(p.permalink)}&show_text=false&width=560`}
                title="Vidéo de la publication"
                allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                allowFullScreen
                loading="lazy"
              />
            ) : (
              <ImagePublication src={sourceImage({ ...p, a_photo: aPhoto }, version)} code={p.page_code} sansImage={libelleSansPhoto({ a_photo: aPhoto, media_url: p.media_url })} />
            )}
          </div>
          <div className="texte">
            <div className="pastilles">
              <span className="pastille">{p.format ?? A_COMPLETER}</span>
              <Engagement valeur={p.engagement_rate} />
            </div>
            <div>
              <div className="eyebrow">{p.page_nom}</div>
              <div className="discret">{dateLocale(p.published_at)}</div>
            </div>
            {enAttente && p.capture_due_at && (
              <p className="discret">
                Mesure prévue le {dateHeure(new Date(p.capture_due_at))}. Elle est mesurée à 36 h, puis actualisée automatiquement.
              </p>
            )}
            <div className="stats-grille">
              {chiffres.map(([cle, libelle, valeur]) => (
                <div className="stat" key={cle}>
                  <div className="libelle">{libelle}</div>
                  <div className={`valeur${valeur == null ? ' indisponible' : ''}`}>{valeur == null ? libelleManquant(etat) : nombre(valeur)}</div>
                </div>
              ))}
              <div className="stat">
                <div className="libelle">Engagement</div>
                <div className={`valeur${p.engagement_rate == null ? ' indisponible' : ''}`}>
                  {p.engagement_rate == null ? libelleManquant(etat) : tauxEng(p.engagement_rate)}
                </div>
              </div>
            </div>
            <p style={{ lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{p.caption ?? 'Publication sans texte.'}</p>
            {p.explication && <p className="discret">{p.explication}</p>}
            <AnalysePublication key={versionAnalyse} id={p.id} />
            <EvolutionPublication
              id={p.id}
              peutActualiser={Boolean(moi.donnees && peutEditer(moi.donnees.role))}
              onActualisee={(m) => {
                setP((c) => ({
                  ...c,
                  likes: m.likes,
                  comments: m.comments,
                  shares: m.shares,
                  views: m.views,
                  reach: m.reach,
                  engagement_rate: m.engagement_rate,
                  donnees_indisponibles: m.donnees_indisponibles,
                }));
                setVersionAnalyse((v) => v + 1);
                onActualisee?.();
              }}
            />
            {!enAttente && indisponibles.length > 0 && (
              <p className="discret">
                Non renseignées : {indisponibles.map(libelleMetrique).join(', ')}.
                {indisponibles.some((c) => NON_FOURNIES_PAR_META.includes(c)) && ' Meta ne fournit pas toujours ces mesures.'}
              </p>
            )}
            {moi.donnees && peutEditer(moi.donnees.role) && (
              <AjoutPhoto
                chemin={`/medias/posts/${p.id}/capture`}
                libelle={aPhoto ? 'Remplacer la photo' : 'Ajouter une photo'}
                onAjoutee={() => { setCaptee(true); setVersion((v) => v + 1); onAjoutee?.(); }}
              />
            )}
            {p.permalink && (
              <a className="bouton secondaire" href={p.permalink} target="_blank" rel="noreferrer">
                <ExternalLink /> Ouvrir sur Facebook
              </a>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
