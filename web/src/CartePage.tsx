// Carte d'une page : bandeau photo, avatar, progression vers l'objectif, engagement et score.
import { Link } from 'react-router-dom';
import { A_COMPLETER, nombre, pourcentage, tauxEng } from './api';
import { Avatar, Barre, Photo, Statut } from './ui';

export type PageCarte = {
  code: string;
  nom: string;
  domaine: string | null;
  statut: string;
  statut_objectif: string;
  acces_configure?: boolean;
  a_photo_profil?: boolean;
  a_photo_couverture?: boolean;
  followers_actuels: number | null;
  followers_cibles: number;
  /** Abonnés au départ du suivi (réglages de la page). */
  followers_initiaux?: number | null;
  progression: number | null;
};

export type ResumePage = {
  engagement: number | null;
  score: number | null;
  publications: number;
};

export function CartePage({ p, r }: { p: PageCarte; r?: ResumePage }) {
  const acces = p.statut === 'actif'
    ? 'Collecte active'
    : p.acces_configure ? 'Token enregistré' : 'En attente d’accès';

  return (
    <Link to={`/pages/${p.code}`} className="carte page-carte">
      <Photo src={p.a_photo_couverture ? `/api/medias/pages/${p.code}/couverture` : null} code={p.code} className="bandeau" />
      <div className="corps">
        <div className="ligne">
          <Avatar code={p.code} nom={p.nom} src={p.a_photo_profil ? `/api/medias/pages/${p.code}/profil` : null} />
          <Statut valeur={p.statut_objectif} />
        </div>
        <div>
          <h3>{p.nom}</h3>
          <span className="tag">{p.domaine ?? A_COMPLETER}</span>
        </div>
        <div>
          <Barre valeur={p.progression} />
          <div className="ligne" style={{ marginTop: 9 }}>
            <span className="discret">{p.progression == null ? A_COMPLETER : pourcentage(p.progression)}</span>
            <span className="discret">{p.followers_actuels == null ? A_COMPLETER : nombre(p.followers_actuels)} / {nombre(p.followers_cibles)}</span>
          </div>
        </div>
        <div className="chiffres-duo">
          <span>Engagement <strong>{r?.engagement == null ? A_COMPLETER : tauxEng(r.engagement)}</strong></span>
          <span>Score <strong>{r?.score == null ? A_COMPLETER : `${r.score}/100`}</strong></span>
        </div>
        <span className="discret">{acces}</span>
      </div>
    </Link>
  );
}
