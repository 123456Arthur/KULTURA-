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
    verdict?: 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer';
    rythme_tenu?: number | null;
    abonnes_requis_par_mois?: number | null;
    abonnes_gagnes_par_mois?: number | null;
    projection?: number | null;
    depart?: number | null;
    progression_depart?: number | null;
    objectif_semaine?: number | null;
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
  heures_programme?: { lundi: string; heures: { heure: number; preuve: string | null }[] } | null;
  jours_de_percee: { jour: string; gain: number; publications_ce_jour: number }[];
  qualite_des_donnees: {
    publications: number;
    avec_photo: number;
    partages_connus: number;
    impressions_connues: number;
    vues_connues?: number;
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

const signe = (v: number) => `${v >= 0 ? '+' : '−'}${nombre(Math.abs(Math.round(v)))}`;

/** Les mots du verdict, les mêmes que Cap 2027 et le tableau de bord. */
const MOTS_VERDICT: Record<string, string> = {
  atteint: 'Objectif atteint',
  en_avance: 'En avance sur le rythme',
  dans_le_rythme: 'Dans le rythme',
  a_accelerer: 'Rythme à accélérer',
  en_retard: 'En retard sur le rythme',
  a_completer: A_COMPLETER,
};

/** Première ligne d'une légende, coupée proprement : le rapport ne recopie pas toute la publication. */
function accroche(texte: string | null): string | null {
  const t = (texte ?? '').trim();
  if (!t) return null;
  const ligne = t.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? t;
  return ligne.length > 160 ? `${ligne.slice(0, 157).trimEnd()}…` : ligne;
}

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
              Depuis le départ : {p.followers_initiaux == null || p.followers_actuels === null || p.followers_cibles <= p.followers_initiaux
                ? A_COMPLETER
                : `${pourcentage(Math.max(0, (p.followers_actuels - p.followers_initiaux) / (p.followers_cibles - p.followers_initiaux)) * 100, 1)} du chemin`}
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
            {r.page.domaine ?? A_COMPLETER} · historique du {dateJour(r.periode.debut)} au {dateJour(r.periode.fin)}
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
            libelle="Depuis le départ"
            valeur={s.progression_depart == null ? A_COMPLETER : pourcentage(s.progression_depart * 100, 1)}
            detail={s.depart == null || s.abonnes === null || s.cible === null
              ? 'Abonnés au départ : À compléter (Réglages)'
              : `${signe(s.abonnes - s.depart)} sur ${nombre(s.cible - s.depart)} à gagner (départ : ${nombre(s.depart)})`}
          />
          <Kpi
            libelle="Rythme des 30 derniers jours"
            valeur={s.abonnes_gagnes_par_mois == null ? A_COMPLETER : `${signe(s.abonnes_gagnes_par_mois)} / mois`}
            detail={s.abonnes_requis_par_mois == null ? 'Rythme requis : À compléter' : `Requis : ${signe(s.abonnes_requis_par_mois)} / mois${s.rythme_tenu == null ? '' : ` (${Math.round(s.rythme_tenu * 100)} % tenu)`}`}
          />
          <Kpi
            libelle="État"
            valeur={s.verdict ? MOTS_VERDICT[s.verdict] ?? A_COMPLETER : A_COMPLETER}
            detail={s.projection == null || s.cible === null || s.restant === 0
              ? (s.jours_restants === null ? undefined : `${nombre(s.jours_restants)} jours restants`)
              : s.projection < s.cible
                ? `À ce rythme : ${nombre(s.projection)} abonnés à l’échéance, ${nombre(s.cible - s.projection)} de moins que la cible`
                : `À ce rythme : ${nombre(s.projection)} abonnés à l’échéance`}
          />
          <Kpi
            libelle="Objectif de la semaine"
            valeur={s.objectif_semaine == null ? A_COMPLETER : `${signe(s.objectif_semaine)} abonnés`}
            detail="Le même chiffre que le Programme et le Débrief"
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
                <span className="rapport-rang" aria-label={`Rang ${t.rang}`}>{t.rang}</span>
                <strong className={accroche(t.texte) ? undefined : 'sans-texte'}>{accroche(t.texte) ?? 'Publication sans texte'}</strong>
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
              <thead><tr><th>Format</th><th>Publications</th><th>Médiane</th><th>Moyenne</th></tr></thead>
              <tbody>
                {r.formats.map((f) => (
                  <tr key={f.format} className={f.publications < 8 ? 'petit-echantillon' : undefined}>
                    <td>{f.format}</td>
                    <td>{nombre(f.publications)}{f.publications < 8 ? ' *' : ''}</td>
                    <td>{scoreBrut(f.score_median)}</td>
                    <td>{scoreBrut(f.score_moyen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
          <p className="discret rapport-note-table">
            Classés par médiane (réactions + commentaires) : une seule publication virale ne tire pas le classement.
            {r.formats.some((f) => f.publications < 8) ? ' * Moins de 8 publications : trop peu pour comparer.' : ''}
          </p>
        </section>

        <section className="rapport-bloc" aria-labelledby="creneaux-titre">
          <h2 id="creneaux-titre">Heures du Programme</h2>
          {!r.heures_programme || r.heures_programme.heures.length === 0 ? (
            <p className="discret">{A_COMPLETER} : il faut au moins 8 publications mesurées dans une même tranche de 3 h.</p>
          ) : (
            <ul className="rapport-liste">
              {r.heures_programme.heures.map((h) => (
                <li key={h.heure}>
                  <strong>{h.heure} h</strong>
                  <span className="discret">{h.preuve ?? A_COMPLETER}</span>
                </li>
              ))}
            </ul>
          )}
          <Link className="lien-discret no-print" to={`/semaine?page=${encodeURIComponent(r.page.code)}`}>Voir le Programme de la semaine</Link>
        </section>
      </div>

      <section className="rapport-bloc" aria-labelledby="percees-titre">
        <h2 id="percees-titre">Jours de percée</h2>
        {r.jours_de_percee.length === 0 ? <p className="discret">Aucune journée de percée enregistrée.</p> : (
          <ul className="rapport-liste">
            {r.jours_de_percee.map((p) => (
              <li key={p.jour}>
                <strong>{dateJour(p.jour)}</strong>
                <span className="discret">+{nombre(p.gain)} abonnés · {p.publications_ce_jour === 0 ? 'aucune publication' : `${nombre(p.publications_ce_jour)} publication${p.publications_ce_jour > 1 ? 's' : ''}`} ce jour-là · la publication qui l’explique le mieux est citée dans « Analyse et conseils »</span>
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
          <li><strong>Vues connues</strong><span className="discret">{r.qualite_des_donnees.vues_connues === undefined ? A_COMPLETER : `${nombre(r.qualite_des_donnees.vues_connues)} sur ${nombre(r.qualite_des_donnees.publications)}`}</span></li>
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
        Les données absentes restent marquées « {A_COMPLETER} » ou « {INDISPONIBLE} ». La note est calculée sur les 30 derniers jours.
      </p>
    </article>
  );
}
