// Publications : carte photo en grand et fenêtre de détail (photo, chiffres, lien).
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, ImageOff, Play, X } from 'lucide-react';
import { A_COMPLETER, INDISPONIBLE, dateLocale, nombre, tauxEng } from './api';

export type Publication = {
  id: string;
  published_at: string;
  permalink: string | null;
  caption?: string | null;
  format: string | null;
  page_code?: string;
  page_nom: string;
  a_photo: boolean;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views?: number | null;
  reach: number | null;
  engagement_rate: string | number | null;
  donnees_indisponibles?: string[] | null;
  capture_status?: string;
  explication?: string;
};

function Engagement({ valeur }: { valeur: string | number | null }) {
  return valeur === null ? null : <span className="pastille engagement">{tauxEng(valeur)}</span>;
}

export function CartePhoto({ p, rang, onOuvrir }: { p: Publication; rang?: number; onOuvrir: () => void }) {
  return (
    <button type="button" className="photo" onClick={onOuvrir} aria-label={`Ouvrir la publication de ${p.page_nom}`}>
      {p.a_photo ? (
        <img src={`/api/medias/posts/${p.id}`} alt="" loading="lazy" />
      ) : (
        <div className="sans-image"><ImageOff /><span>Photo indisponible</span></div>
      )}
      <div className="voile" />
      {p.format === 'vidéo' && <span className="lecture" aria-hidden="true"><Play /></span>}
      <div className="infos">
        <div className="pastilles">
          {rang !== undefined && <span className="pastille tendance">#{rang}</span>}
          <span className="pastille">{p.format ?? A_COMPLETER}</span>
          <Engagement valeur={p.engagement_rate} />
        </div>
        <div className="date">{p.page_nom} · {dateLocale(p.published_at)}</div>
        <div className="legende">{p.caption ?? 'Publication sans texte'}</div>
      </div>
    </button>
  );
}

export function FenetrePublication({ p, fermer }: { p: Publication; fermer: () => void }) {
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [fermer]);

  const chiffres: [string, number | null | undefined][] = [
    ['J’aime', p.likes],
    ['Commentaires', p.comments],
    ['Partages', p.shares],
    ['Portée', p.reach],
    ['Vues', p.views],
  ];
  const indisponibles = p.donnees_indisponibles ?? [];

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
            ) : p.a_photo ? (
              <img src={`/api/medias/posts/${p.id}`} alt="" />
            ) : (
              <div className="sans-image" style={{ padding: 30, color: 'var(--texte-2)', display: 'grid', placeItems: 'center', gap: 8 }}>
                <ImageOff /><span>Photo indisponible</span>
              </div>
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
            <p style={{ lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{p.caption ?? 'Publication sans texte.'}</p>
            <div className="stats-grille">
              {chiffres.map(([libelle, valeur]) => (
                <div className="stat" key={libelle}>
                  <div className="libelle">{libelle}</div>
                  <div className={`valeur${valeur == null ? ' indisponible' : ''}`}>{valeur == null ? INDISPONIBLE : nombre(valeur)}</div>
                </div>
              ))}
              <div className="stat">
                <div className="libelle">Engagement</div>
                <div className={`valeur${p.engagement_rate == null ? ' indisponible' : ''}`}>
                  {p.engagement_rate == null ? INDISPONIBLE : tauxEng(p.engagement_rate)}
                </div>
              </div>
            </div>
            {p.explication && <p className="discret">{p.explication}</p>}
            {indisponibles.length > 0 && (
              <p className="discret">Métriques indisponibles : {indisponibles.join(', ')}</p>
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
