import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft } from 'lucide-react';
import { A_COMPLETER, TZ, nombre, pourcentage } from '../api';
import { CartePhoto, FenetrePublication, type Publication } from '../Galerie';
import { Avatar, Barre, Chargement, Erreur, Kpi, Photo, Statut, Vide, useDonnees } from '../ui';

type Detail = {
  page: {
    code: string; nom: string; domaine: string | null; statut: string; acces_configure: boolean;
    followers_initiaux: number | null; followers_cibles: number; followers_actuels: number | null;
    progression: number | null; statut_objectif: string;
    a_photo_profil: boolean; a_photo_couverture: boolean;
  };
  objectifs: { periode_debut: string | null; periode_fin: string | null; cible_followers: number | null }[];
  evolution: { jour: string; followers: number | null }[];
};

const dateCourte = (valeur: string | null) =>
  valeur ? new Date(valeur).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }) : A_COMPLETER;

export default function PageDetail() {
  const { code = '' } = useParams();
  const detail = useDonnees<Detail>(`/pages/${encodeURIComponent(code)}/dashboard`);
  const posts = useDonnees<Publication[]>(`/posts?page=${encodeURIComponent(code)}`);
  const [ouverte, setOuverte] = useState<Publication | null>(null);

  const retour = (
    <Link to="/pages" className="lien-discret" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 16 }}>
      <ArrowLeft size={16} /> Toutes les pages
    </Link>
  );

  if (detail.erreur) return <>{retour}<Erreur texte={detail.erreur} /></>;
  if (!detail.donnees) return <>{retour}<Chargement n={2} /></>;

  const { page, objectifs, evolution } = detail.donnees;
  const publications = posts.donnees ?? [];
  const libelleJour = (iso: string) =>
    new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', timeZone: TZ });

  return (
    <>
      {retour}
      <section className="heros">
        <Photo
          src={page.a_photo_couverture ? `/api/medias/pages/${page.code}/couverture` : null}
          code={page.code}
          className="heros-image"
        />
        <div className="heros-ligne">
          <Avatar
            code={page.code}
            nom={page.nom}
            src={page.a_photo_profil ? `/api/medias/pages/${page.code}/profil` : null}
            grand
          />
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="eyebrow">{page.domaine ?? A_COMPLETER}</div>
            <h1>{page.nom}</h1>
            <div className="heros-meta">
              <Statut valeur={page.statut_objectif} />
              <span className="tag">
                {page.statut === 'actif' ? 'Collecte active' : page.acces_configure ? 'Token enregistré' : 'En attente d’accès'}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="kpis">
        <Kpi
          libelle="Abonnés actuels"
          valeur={page.followers_actuels === null ? null : nombre(page.followers_actuels)}
          detail={page.followers_initiaux === null ? undefined : `Départ : ${nombre(page.followers_initiaux)}`}
        />
        <Kpi libelle="Objectif" valeur={nombre(page.followers_cibles)} detail={`Échéance : ${objectifs[0]?.periode_fin ? dateCourte(objectifs[0].periode_fin) : A_COMPLETER}`} />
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

      <section className="section">
        <div className="section-entete">
          <h2>Évolution des abonnés</h2>
          <span className="discret">{evolution.length} relevé{evolution.length > 1 ? 's' : ''}</span>
        </div>
        <div className="carte" style={{ height: 300, padding: 16 }}>
          {evolution.length < 2 ? (
            <Vide titre="Pas encore assez de relevés">La courbe apparaît après au moins deux relevés automatiques.</Vide>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={evolution.map((e) => ({ jour: libelleJour(e.jour), followers: e.followers }))}>
                <defs>
                  <linearGradient id="courbe" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8b9cff" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="#8b9cff" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="jour" stroke="#7f8aa3" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis stroke="#7f8aa3" tickLine={false} axisLine={false} fontSize={12} width={64} tickFormatter={(v) => nombre(Number(v))} />
                <Tooltip
                  contentStyle={{ background: '#0b1222', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12 }}
                  labelStyle={{ color: '#aab3c7' }}
                  formatter={(valeur) => [nombre(Number(valeur)), 'Abonnés']}
                />
                <Area type="monotone" dataKey="followers" stroke="#8b9cff" strokeWidth={2.5} fill="url(#courbe)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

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
            {publications.slice(0, 12).map((p) => (
              <CartePhoto key={p.id} p={p} onOuvrir={() => setOuverte(p)} />
            ))}
          </div>
        )}
      </section>

      {ouverte && <FenetrePublication p={ouverte} fermer={() => setOuverte(null)} />}
    </>
  );
}
