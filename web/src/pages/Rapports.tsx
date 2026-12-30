// Rapport automatique par page. Tout est calculé par le serveur à partir des données collectées.
// Une information absente reste « À compléter » ou « Donnée indisponible », jamais un zéro inventé.
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, FileText, Printer } from 'lucide-react';
import { A_COMPLETER, INDISPONIBLE, TZ, dateLocale, nombre, pourcentage } from '../api';
import { Chargement, Entete, Erreur, Kpi, Vide, useDonnees } from '../ui';
import type { PageCarte } from '../CartePage';
import { LIBELLES } from '../lib/alertes-libelles';
import '../rapport.css';

type Priorite = 'haute' | 'moyenne' | 'basse';

type Rapport = {
  genere_le: string;
  page: { nom: string; code: string; domaine: string | null; statut: string; cible: number; date_cible: string | null };
  periode: { debut: string; fin: string };
  note: { score: number | null; partiel: boolean; forts: string[]; faibles: string[] };
  synthese: {
    abonnes: number | null;
    cible: number | null;
    progression: number | null;
    restant: number | null;
    rythme_observe: number | null;
    rythme_hors_pics: number | null;
    rythme_requis: number | null;
    jours_restants: number | null;
    en_retard: boolean | null;
    publications: number;
    publications_mesurees: number;
    derniere_publication: string | null;
  };
  recommandations: { priorite: Priorite; titre: string; action: string }[];
  meilleures_publications: {
    rang: number;
    texte: string | null;
    format: string | null;
    publiee_le: string | null;
    lien: string | null;
    score: number | null;
    raisons: string[];
  }[];
  formats: { format: string; publications: number; score_moyen: number | null; score_median: number | null }[];
  meilleurs_creneaux: { jour: string; heure: number; publications: number; score_moyen: number | null }[];
  jours_de_percee: { jour: string; gain: number; publications_ce_jour: number }[];
  qualite_des_donnees: {
    publications: number;
    avec_photo: number;
    partages_connus: number;
    impressions_connues: number;
    videos: number;
    videos_avec_vues: number;
  };
  conseils: { niveau: string; titre: string; detail: string; action?: string }[];
  alertes: { type: string; message: string; created_at: string }[];
  idees: { titre: string; statut: string; origine: string; objectif: string | null; source_lien: string | null }[];
  veille: { nom: string; url: string | null; notes: string | null }[];
};

const LIBELLE_PRIORITE: Record<Priorite, string> = {
  haute: 'Priorité haute',
  moyenne: 'À faire bientôt',
  basse: 'Pour plus tard',
};

const LIBELLE_NIVEAU: Record<string, string> = {
  percee: 'Percée',
  succes: 'Bon signe',
  alerte: 'Alerte',
  attention: 'Attention',
  info: 'Information',
};

const decimal = (v: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(v);

/** Date « AAAA-MM-JJ » calculée à Madagascar, en lettres. */
function dateJour(jour: string): string {
  return new Date(`${jour}T12:00:00+03:00`).toLocaleDateString('fr-FR', {
    timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}

/** Score brut d’une publication : réactions + commentaires. Ce n’est pas un taux. */
const scoreBrut = (v: number | null) => (v === null ? A_COMPLETER : nombre(Math.round(v)));

export default function Rapports() {
  const pages = useDonnees<PageCarte[]>('/pages');
  return (
    <>
      <Entete
        eyebrow="Rapports"
        titre="Rapports par page"
        sous="Un rapport complet pour chaque page : où elle en est, ce qui a marché et ce qu’il faut faire. Imprimable en PDF."
      />
      {pages.erreur && <Erreur texte={pages.erreur} />}
      {!pages.donnees && !pages.erreur && <Chargement n={4} />}
      {pages.donnees && pages.donnees.length === 0 && (
        <Vide titre="Aucune page">Les rapports apparaissent dès qu’une page est ajoutée.</Vide>
      )}
      <div className="grille rapports-index">
        {(pages.donnees ?? []).map((p) => (
          <Link key={p.code} to={`/rapports/${encodeURIComponent(p.code)}`} className="carte rapport-carte">
            <FileText aria-hidden="true" />
            <strong>{p.nom}</strong>
            <span className="discret">{p.domaine ?? A_COMPLETER}</span>
            <span className="discret">
              Progression : {p.progression === null ? A_COMPLETER : pourcentage(p.progression, 1)}
            </span>
            <span className="rapport-carte-action">Ouvrir le rapport <ArrowRight size={16} aria-hidden="true" /></span>
          </Link>
        ))}
      </div>
    </>
  );
}

export function RapportPage() {
  const { code = '' } = useParams();
  const rapport = useDonnees<Rapport>(`/pages/${encodeURIComponent(code)}/rapport`);
  // Un rapport d’une autre page ne doit jamais rester affiché pendant le chargement.
  const r = rapport.donnees && rapport.donnees.page.code === code ? rapport.donnees : null;

  if (!r && rapport.erreur) {
    return (
      <>
        <Entete eyebrow="Rapport" titre="Rapport indisponible" />
        <Erreur texte={rapport.erreur} />
        <Link to="/rapports" className="lien-discret">Retour aux rapports</Link>
      </>
    );
  }
  if (!r) return <Chargement n={4} />;

  const s = r.synthese;
  const pasDeRecommandation = r.recommandations.length === 0;

  return (
    <article className="rapport" aria-label={`Rapport de ${r.page.nom}`}>
      <header className="rapport-entete">
        <div>
          <div className="eyebrow">Rapport de pilotage</div>
          <h1>{r.page.nom}</h1>
          <p className="sous-titre">
            {r.page.domaine ?? A_COMPLETER} · période du {dateJour(r.periode.debut)} au {dateJour(r.periode.fin)}
          </p>
          <p className="discret">Généré le {dateLocale(r.genere_le)}</p>
        </div>
        <button type="button" className="secondaire no-print" onClick={() => window.print()}>
          <Printer /> Imprimer ou enregistrer en PDF
        </button>
      </header>

      <section className="carte rapport-note" aria-labelledby="note-titre">
        <div className="rapport-score">
          <span className="rapport-score-valeur">{r.note.score === null ? A_COMPLETER : Math.round(r.note.score)}</span>
          <span className="rapport-score-sur">/ 100</span>
        </div>
        <div className="rapport-note-texte">
          <h2 id="note-titre">Note de la page</h2>
          {r.note.partiel && (
            <p className="discret">Note partielle : certaines données manquent pour la calculer entièrement.</p>
          )}
          <p><strong>Points forts :</strong> {r.note.forts.length > 0 ? r.note.forts.join(', ') : A_COMPLETER}</p>
          <p><strong>Points faibles :</strong> {r.note.faibles.length > 0 ? r.note.faibles.join(', ') : A_COMPLETER}</p>
        </div>
      </section>

      <section className="rapport-bloc" aria-labelledby="synthese-titre">
        <h2 id="synthese-titre">Où en est la page</h2>
        <div className="rapport-kpis">
          <Kpi libelle="Abonnés" valeur={s.abonnes === null ? INDISPONIBLE : nombre(s.abonnes)} />
          <Kpi
            libelle="Objectif"
            valeur={s.cible === null ? A_COMPLETER : `${nombre(s.cible)} abonnés`}
            detail={r.page.date_cible ? `Date visée : ${dateJour(r.page.date_cible)}` : undefined}
          />
          <Kpi
            libelle="Progression"
            valeur={s.progression === null ? A_COMPLETER : pourcentage(s.progression, 1)}
            detail={s.restant === null ? undefined : `Il reste ${nombre(s.restant)} abonnés`}
          />
          <Kpi
            libelle="Rythme observé"
            valeur={s.rythme_observe === null ? INDISPONIBLE : `${decimal(s.rythme_observe)} / jour`}
            detail={s.rythme_hors_pics === null ? undefined : `Hors pics : ${decimal(s.rythme_hors_pics)} / jour`}
          />
          <Kpi
            libelle="Rythme requis"
            valeur={s.rythme_requis === null ? A_COMPLETER : `${decimal(s.rythme_requis)} / jour`}
            detail="Pour atteindre l’objectif à temps"
          />
          <Kpi
            libelle="Jours restants"
            valeur={s.jours_restants === null ? A_COMPLETER : `${nombre(s.jours_restants)} j`}
            detail={s.en_retard === null ? undefined : s.en_retard ? 'Objectif en retard au rythme actuel' : 'Objectif sur la trajectoire'}
          />
          <Kpi
            libelle="Publications mesurées"
            valeur={`${nombre(s.publications_mesurees)} / ${nombre(s.publications)}`}
            detail={s.derniere_publication ? `Dernière : ${dateLocale(s.derniere_publication)}` : `Dernière : ${A_COMPLETER}`}
          />
        </div>
      </section>

      <section className="rapport-bloc" aria-labelledby="reco-titre">
        <h2 id="reco-titre">Ce qu’il faut faire</h2>
        {pasDeRecommandation && <p className="discret">Rien d’urgent : continue le rythme actuel et surveille la courbe.</p>}
        <ol className="rapport-recos">
          {r.recommandations.map((reco, i) => (
            <li key={`${reco.titre}-${i}`} className={`reco ${reco.priorite}`}>
              <span className={`badge ${reco.priorite}`}>{LIBELLE_PRIORITE[reco.priorite]}</span>
              <strong>{reco.titre}</strong>
              <span>{reco.action}</span>
            </li>
          ))}
        </ol>
      </section>

      {r.conseils.length > 0 && (
        <section className="rapport-bloc" aria-labelledby="conseils-titre">
          <h2 id="conseils-titre">Analyse et conseils</h2>
          <ul className="rapport-conseils">
            {r.conseils.map((c, i) => (
              <li key={`${c.titre}-${i}`} className={`conseil ${c.niveau}`}>
                <span className="badge">{LIBELLE_NIVEAU[c.niveau] ?? c.niveau}</span>
                <strong>{c.titre}</strong>
                <span>{c.detail}</span>
                {c.action && <em>Action : {c.action}</em>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rapport-bloc" aria-labelledby="top-titre">
        <h2 id="top-titre">Publications qui ont le plus marché</h2>
        <p className="discret">Score : réactions + commentaires. Chaque publication est comparée aux autres de la même page.</p>
        {r.meilleures_publications.length === 0 && <p className="discret">{A_COMPLETER} : aucune publication mesurée.</p>}
        <ol className="rapport-top">
          {r.meilleures_publications.map((t) => (
            <li key={t.rang}>
              <div className="rapport-top-entete">
                <span className="rang">{t.rang}</span>
                <strong>{t.texte?.trim() ? t.texte : A_COMPLETER}</strong>
              </div>
              <div className="discret">
                {t.format ?? A_COMPLETER} · {t.publiee_le ? dateLocale(t.publiee_le) : A_COMPLETER} · score {scoreBrut(t.score)}
                {t.lien && <> · <a className="lien-discret" href={t.lien} target="_blank" rel="noreferrer">Voir</a></>}
              </div>
              {t.raisons.length > 0 && (
                <ul className="rapport-raisons">{t.raisons.map((x, j) => <li key={j}>{x}</li>)}</ul>
              )}
            </li>
          ))}
        </ol>
      </section>

      <div className="rapport-deux">
        <section className="rapport-bloc" aria-labelledby="formats-titre">
          <h2 id="formats-titre">Formats</h2>
          {r.formats.length === 0 ? <p className="discret">{A_COMPLETER}</p> : (
            <div className="rapport-table-wrap">
            <table className="rapport-table">
              <thead><tr><th>Format</th><th>Publications</th><th>Score moyen</th><th>Score médian</th></tr></thead>
              <tbody>
                {r.formats.map((f) => (
                  <tr key={f.format}>
                    <td>{f.format}</td>
                    <td>{nombre(f.publications)}</td>
                    <td>{scoreBrut(f.score_moyen)}</td>
                    <td>{scoreBrut(f.score_median)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>

        <section className="rapport-bloc" aria-labelledby="creneaux-titre">
          <h2 id="creneaux-titre">Meilleurs moments</h2>
          {r.meilleurs_creneaux.length === 0 ? <p className="discret">{A_COMPLETER}</p> : (
            <ul className="rapport-liste">
              {r.meilleurs_creneaux.map((c) => (
                <li key={`${c.jour}-${c.heure}`}>
                  <strong>{c.jour} à {c.heure} h</strong>
                  <span className="discret">{nombre(c.publications)} publication{c.publications > 1 ? 's' : ''} · score moyen {scoreBrut(c.score_moyen)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rapport-bloc" aria-labelledby="percees-titre">
        <h2 id="percees-titre">Jours de percée</h2>
        {r.jours_de_percee.length === 0 ? <p className="discret">Aucune journée de percée enregistrée.</p> : (
          <ul className="rapport-liste">
            {r.jours_de_percee.map((p) => (
              <li key={p.jour}>
                <strong>{dateJour(p.jour)}</strong>
                <span className="discret">+{nombre(p.gain)} abonnés · {nombre(p.publications_ce_jour)} publication{p.publications_ce_jour > 1 ? 's' : ''} ce jour-là</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rapport-bloc" aria-labelledby="qualite-titre">
        <h2 id="qualite-titre">Qualité des données</h2>
        <ul className="rapport-liste">
          <li><strong>Photos</strong><span className="discret">{nombre(r.qualite_des_donnees.avec_photo)} sur {nombre(r.qualite_des_donnees.publications)} publications</span></li>
          <li><strong>Partages connus</strong><span className="discret">{nombre(r.qualite_des_donnees.partages_connus)} sur {nombre(r.qualite_des_donnees.publications)}</span></li>
          <li><strong>Impressions connues</strong><span className="discret">{nombre(r.qualite_des_donnees.impressions_connues)} sur {nombre(r.qualite_des_donnees.publications)}</span></li>
          <li><strong>Vidéos avec vues</strong><span className="discret">{nombre(r.qualite_des_donnees.videos_avec_vues)} sur {nombre(r.qualite_des_donnees.videos)}</span></li>
        </ul>
      </section>

      <section className="rapport-bloc" aria-labelledby="alertes-titre">
        <h2 id="alertes-titre">Alertes ouvertes</h2>
        {r.alertes.length === 0 ? <p className="discret">Aucune alerte ouverte pour cette page.</p> : (
          <ul className="rapport-liste">
            {r.alertes.map((a, i) => (
              <li key={`${a.type}-${i}`}>
                <strong>{LIBELLES[a.type] ?? a.type}</strong>
                <span className="discret">{a.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rapport-bloc" aria-labelledby="idees-titre">
        <h2 id="idees-titre">Idées en cours</h2>
        {r.idees.length === 0 ? <p className="discret">Aucune idée enregistrée pour cette page.</p> : (
          <ul className="rapport-liste">
            {r.idees.map((i, n) => (
              <li key={`${i.titre}-${n}`}>
                <strong>{i.titre}</strong>
                <span className="discret">
                  {i.origine === 'agent' ? 'Proposée par l’agent' : 'Ajoutée à la main'}
                  {i.objectif ? ` · objectif : ${i.objectif}` : ''}
                  {i.source_lien && <> · <a className="lien-discret" href={i.source_lien} target="_blank" rel="noreferrer">publication source</a></>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rapport-bloc" aria-labelledby="veille-titre">
        <h2 id="veille-titre">Concurrents suivis dans ce domaine</h2>
        {r.veille.length === 0 ? <p className="discret">{A_COMPLETER} : aucun concurrent suivi pour ce domaine.</p> : (
          <ul className="rapport-liste">
            {r.veille.map((c, i) => (
              <li key={`${c.nom}-${i}`}>
                <strong>{c.nom}</strong>
                <span className="discret">{c.notes ?? A_COMPLETER}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="discret rapport-pied">
        Les données absentes restent marquées « {A_COMPLETER} » ou « {INDISPONIBLE} ». Le taux d’engagement n’apparaît que lorsqu’il peut être calculé.
      </p>
    </article>
  );
}
