import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { A_COMPLETER, TZ, nombre, pourcentage } from '../api';
import { CartePhoto, FenetrePublication, type Publication } from '../Galerie';
import PanneauExpert from '../expert/PanneauExpert';
import { AjoutPhoto, peutEditer } from '../photos';
import { Avatar, Barre, Chargement, Erreur, Kpi, Photo, Statut, Vide, useDonnees } from '../ui';

type Detail = {
  page: {
    code: string; nom: string; domaine: string | null; statut: string; acces_configure: boolean;
    followers_initiaux: number | null; followers_cibles: number; followers_actuels: number | null;
    progression: number | null; statut_objectif: string;
    a_photo_profil: boolean; a_photo_couverture: boolean;
  };
  objectifs: { periode_debut: string | null; periode_fin: string | null; cible_followers: number | null }[];
};

type ExpertResume = {
  page: { dateCible: string | null };
  objectif: { enRetard: boolean | null; dateCible: string | null } | null;
};

const dateCourte = (valeur: string | null) =>
  valeur ? new Date(valeur).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }) : A_COMPLETER;

export default function PageDetail({ role }: { role: string }) {
  const { code = '' } = useParams();
  const detail = useDonnees<Detail>(`/pages/${encodeURIComponent(code)}/dashboard`);
  const posts = useDonnees<Publication[]>(`/posts?page=${encodeURIComponent(code)}`);
  const expert = useDonnees<ExpertResume>(`/pages/${encodeURIComponent(code)}/expert`);
  const [ouverte, setOuverte] = useState<Publication | null>(null);
  const [versionPhoto, setVersionPhoto] = useState(0);

  const retour = (
    <Link to="/pages" className="lien-discret" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 16 }}>
      <ArrowLeft size={16} /> Toutes les pages
    </Link>
  );

  if (detail.erreur) return <>{retour}<Erreur texte={detail.erreur} /></>;
  if (!detail.donnees) return <>{retour}<Chargement n={2} /></>;

  const { page, objectifs } = detail.donnees;
  const publications = posts.donnees ?? [];
  // Un seul calcul du statut et de l’échéance : ceux du tableau expert, affichés aussi en haut de page.
  // Le verdict unique du rythme (le même que Cap 2027 et le tableau de bord).
  const verdictExpert = (expert.donnees?.objectif as { verdict?: string } | undefined)?.verdict;
  const statutAffiche = verdictExpert ?? page.statut_objectif;
  const echeance = objectifs[0]?.periode_fin ?? expert.donnees?.objectif?.dateCible ?? expert.donnees?.page.dateCible ?? null;

  return (
    <>
      {retour}
      <section className="heros">
        <Photo
          src={page.a_photo_couverture ? `/api/medias/pages/${page.code}/couverture?v=${versionPhoto}` : null}
          code={page.code}
          className="heros-image"
        />
        <div className="heros-ligne">
          <Avatar
            code={page.code}
            nom={page.nom}
            src={page.a_photo_profil ? `/api/medias/pages/${page.code}/profil?v=${versionPhoto}` : null}
            grand
          />
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="eyebrow">{page.domaine ?? A_COMPLETER}</div>
            <h1>{page.nom}</h1>
            <div className="heros-meta">
              <Statut valeur={statutAffiche} />
              <span className="tag">
                {page.statut === 'actif' ? 'Collecte active' : page.acces_configure ? 'Token enregistré' : 'En attente d’accès'}
              </span>
            </div>
            {peutEditer(role) && (
              <div className="actions-photo">
                <AjoutPhoto
                  chemin={`/medias/pages/${page.code}/profil`}
                  libelle="Changer la photo de profil"
                  petit
                  onAjoutee={() => { setVersionPhoto((v) => v + 1); detail.recharger(); }}
                />
                <AjoutPhoto
                  chemin={`/medias/pages/${page.code}/couverture`}
                  libelle="Changer la couverture"
                  petit
                  onAjoutee={() => { setVersionPhoto((v) => v + 1); detail.recharger(); }}
                />
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="kpis">
        <Kpi
          libelle="Abonnés actuels"
          valeur={page.followers_actuels === null ? null : nombre(page.followers_actuels)}
          detail={page.followers_initiaux === null ? undefined : `Départ : ${nombre(page.followers_initiaux)}`}
        />
        <Kpi libelle="Objectif" valeur={nombre(page.followers_cibles)} detail={`Échéance : ${echeance ? dateCourte(echeance) : A_COMPLETER}`} />
        <Kpi libelle="Progression" valeur={pourcentage(page.progression)} detail="Vers l’objectif d’abonnés" />
      </section>

      <section className="carte section" style={{ marginBottom: 30 }}>
        <h2>Progression vers l’objectif</h2>
        <Barre valeur={page.progression} />
        <p className="discret" style={{ marginTop: 12 }}>
          {page.followers_actuels === null
            ? 'La progression apparaîtra après le premier relevé d’abonnés.'
            : `${nombre(page.followers_actuels)} abonnés sur ${nombre(page.followers_cibles)} visés.`}
        </p>
      </section>

      <PanneauExpert
        code={page.code}
        role={role}
        publications={publications}
        onPhotoAjoutee={() => posts.recharger()}
      />

      <section className="section">
        <div className="section-entete"><h2>Objectifs</h2></div>
        {objectifs.length === 0 ? (
          <div className="carte">
            <p className="discret">
              Aucun objectif daté. Début : {A_COMPLETER} · Fin : {A_COMPLETER} · Cible : {nombre(page.followers_cibles)} abonnés.
            </p>
          </div>
        ) : (
          <div className="grille">
            {objectifs.map((o, i) => (
              <div className="carte" key={i}>
                <div className="discret">Période</div>
                <p style={{ marginTop: 6 }}>{dateCourte(o.periode_debut)} → {dateCourte(o.periode_fin)}</p>
                <p className="discret" style={{ marginTop: 6 }}>
                  Cible : {o.cible_followers === null ? A_COMPLETER : `${nombre(o.cible_followers)} abonnés`}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-entete">
          <h2>Publications</h2>
          <span className="discret">{publications.length} détectée{publications.length > 1 ? 's' : ''}</span>
        </div>
        {posts.erreur && <Erreur texte={posts.erreur} />}
        {publications.length === 0 ? (
          <Vide titre="Aucune publication détectée">
            Les publications apparaîtront ici, avec leur photo, après la prochaine passe de collecte.
          </Vide>
        ) : (
          <div className="galerie">
            {publications.map((p) => (
              <CartePhoto key={p.id} p={p} onOuvrir={() => setOuverte(p)} />
            ))}
          </div>
        )}
      </section>

      {ouverte && <FenetrePublication p={ouverte} fermer={() => setOuverte(null)} onAjoutee={() => posts.recharger()} onActualisee={() => posts.recharger()} />}
    </>
  );
}
