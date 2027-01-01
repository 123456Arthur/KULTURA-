import { useState } from 'react';
import { INDISPONIBLE, dateLocale, nombre, tauxEng } from '../api';
import { Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';
import { FenetrePublication, ImagePublication, sourceImage, type Publication } from '../Galerie';
import './classement.css';

/** Ce que le classement renvoie en plus de la publication : mesure complète et moyennes de la page. */
type PublicationClassee = Publication & {
  impressions?: number | string | null;
  followers_at_capture?: number | string | null;
  captured_at?: string | null;
  type_capture?: string | null;
  engagement_moyen_page?: number | string | null;
  interactions_moyennes_page?: number | string | null;
};

const LIBELLE_MESURE: Record<string, string> = {
  'J+36h': 'À 36 h après publication',
  import: 'Import historique',
};

/** Seul un lien https devient cliquable : une donnée inattendue ne produit jamais un lien. */
const lienSur = (lien: string | null | undefined) => (lien && /^https:\/\//.test(lien) ? lien : null);

/** Toutes les mesures d’une publication. Une valeur absente reste « Donnée indisponible », jamais 0. */
function StatistiquesCompletes({ p }: { p: PublicationClassee }) {
  const champs: [string, string][] = [
    ['Publiée le', dateLocale(p.published_at)],
    ['Mesurée le', p.captured_at ? dateLocale(p.captured_at) : INDISPONIBLE],
    ['Type de mesure', p.type_capture ? (LIBELLE_MESURE[p.type_capture] ?? p.type_capture) : INDISPONIBLE],
    ['Format', p.format ?? INDISPONIBLE],
    ['J’aime', nombre(p.likes)],
    ['Commentaires', nombre(p.comments)],
    ['Partages', nombre(p.shares)],
    ['Interactions', nombre(p.interactions)],
    ['Vues', nombre(p.views)],
    ['Impressions', nombre(p.impressions)],
    ['Portée', nombre(p.reach)],
    ['Taux d’engagement', tauxEng(p.engagement_rate)],
    ['Abonnés au moment de la mesure', nombre(p.followers_at_capture)],
    ['Moyenne de la page : taux d’engagement', tauxEng(p.engagement_moyen_page)],
    ['Moyenne de la page : interactions', nombre(p.interactions_moyennes_page)],
  ];
  const lien = lienSur(p.permalink);
  return (
    <dl className="classement-stats">
      {champs.map(([nom, valeur]) => (
        <div key={nom}>
          <dt>{nom}</dt>
          <dd>{valeur}</dd>
        </div>
      ))}
      <div className="classement-stats-lien">
        <dt>Publication sur Facebook</dt>
        <dd>
          {lien ? (
            <a href={lien} target="_blank" rel="noopener noreferrer">
              Ouvrir la publication
            </a>
          ) : (
            INDISPONIBLE
          )}
        </dd>
      </div>
    </dl>
  );
}

export default function Top() {
  const classement = useDonnees<PublicationClassee[]>('/posts/top');
  const [ouverte, setOuverte] = useState<PublicationClassee | null>(null);
  const [statsOuvertes, setStatsOuvertes] = useState<Set<string>>(() => new Set());
  const liste = classement.donnees;

  function basculerStats(id: string) {
    setStatsOuvertes((actuelles) => {
      const suivantes = new Set(actuelles);
      if (suivantes.has(id)) suivantes.delete(id);
      else suivantes.add(id);
      return suivantes;
    });
  }

  return (
    <>
      <Entete
        eyebrow="Classement"
        titre="Les publications qui ont le plus marché"
        sous="Classées par taux d’engagement quand il est disponible, sinon par interactions (réactions, commentaires, partages). Chaque explication compare la publication à la moyenne de sa page. « Statistiques complètes » ouvre toutes les mesures d’une publication."
      />
      {classement.erreur && <Erreur texte={classement.erreur} />}
      {!liste && !classement.erreur && <Chargement n={3} />}
      {liste && liste.length === 0 && (
        <Vide titre="Pas encore de classement">
          Le classement se remplit dès que des publications ont été mesurées 36 heures après leur publication.
        </Vide>
      )}
      {liste && liste.length > 0 && (
        <div className="classement">
          {liste.map((p, i) => {
            const ouvert = statsOuvertes.has(p.id);
            return (
              <article key={p.id} className="carte rang">
                <div className="numero">{i + 1}</div>
                <div className="vignette">
                  <ImagePublication src={sourceImage(p)} code={p.page_code} />
                </div>
                <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
                  <div className="eyebrow" style={{ margin: 0 }}>{p.page_nom} · {p.format ?? INDISPONIBLE}</div>
                  <div className="discret">{dateLocale(p.published_at)}</div>
                  <p style={{ lineHeight: 1.5 }}>{p.explication ?? INDISPONIBLE}</p>
                  <div className="chiffres-duo">
                    <span>Interactions <strong>{p.interactions == null ? INDISPONIBLE : nombre(p.interactions)}</strong></span>
                    <span>Engagement <strong>{p.engagement_rate == null ? INDISPONIBLE : tauxEng(p.engagement_rate)}</strong></span>
                    <span>Portée <strong>{p.reach == null ? INDISPONIBLE : nombre(p.reach)}</strong></span>
                    <span>J’aime <strong>{p.likes == null ? INDISPONIBLE : nombre(p.likes)}</strong></span>
                  </div>
                  <div className="classement-actions">
                    <button type="button" className="secondaire" onClick={() => setOuverte(p)}>
                      Voir la publication
                    </button>
                    <button
                      type="button"
                      className="secondaire"
                      aria-expanded={ouvert}
                      aria-controls={ouvert ? `stats-${p.id}` : undefined}
                      onClick={() => basculerStats(p.id)}
                    >
                      {ouvert ? 'Masquer les statistiques' : 'Statistiques complètes'}
                    </button>
                  </div>
                  {ouvert && (
                    <div id={`stats-${p.id}`}>
                      <StatistiquesCompletes p={p} />
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {ouverte && (
        <FenetrePublication p={ouverte} fermer={() => setOuverte(null)} onAjoutee={() => classement.recharger()} />
      )}
    </>
  );
}
