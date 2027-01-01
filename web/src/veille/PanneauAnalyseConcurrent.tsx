// Analyse d’un concurrent : ses chiffres saisis, sa meilleure publication et les pistes à copier ou à améliorer.
// Les pistes viennent de notre atelier (même domaine) : sans comparaison fiable, elles restent « À compléter ».
import { A_COMPLETER, nombre, tauxEng } from '../api';
import { Erreur } from '../ui';
import './analyse-concurrent.css';

export type PisteConcurrent = { genre: 'copier' | 'tester' | 'ameliorer'; titre: string; detail: string };

export type MeilleureConcurrente = {
  id: string;
  publieeAt: string;
  format: string | null;
  accroche: string | null;
  lien: string | null;
  critere: 'taux' | 'reactions_commentaires';
  valeur: number;
};

export type ReponseAnalyseConcurrent = {
  concurrent: { nom: string; domaine: string; abonnesActuels: number | null };
  analyse: {
    nombreSaisies: number;
    nombreAvecTaux: number;
    tauxMoyen: number | null;
    meilleure: MeilleureConcurrente | null;
    pistes: PisteConcurrent[];
    manques: string[];
    pageComparee: string | null;
  };
};

const LIBELLE_GENRE: Record<PisteConcurrent['genre'], string> = {
  copier: 'Copier',
  tester: 'Tester',
  ameliorer: 'Améliorer',
};

/** Seul un lien https devient cliquable. */
const lienSur = (lien: string | null) => (lien && /^https:\/\//.test(lien) ? lien : null);

export function PanneauAnalyseConcurrent({
  reponse,
  erreur,
}: {
  reponse: ReponseAnalyseConcurrent | null;
  erreur: string | null;
}) {
  if (erreur) return <Erreur texte={erreur} />;
  if (!reponse) return <p className="discret">Chargement de l’analyse…</p>;

  const { concurrent, analyse } = reponse;
  const meilleure = analyse.meilleure;
  const url = meilleure ? lienSur(meilleure.lien) : null;

  return (
    <div className="analyse-concurrent">
      <dl className="analyse-stats">
        <div>
          <dt>Abonnés</dt>
          <dd>{concurrent.abonnesActuels === null ? A_COMPLETER : nombre(concurrent.abonnesActuels)}</dd>
        </div>
        <div>
          <dt>Publications saisies</dt>
          <dd>{nombre(analyse.nombreSaisies)}</dd>
        </div>
        <div>
          <dt>Taux moyen</dt>
          <dd>
            {analyse.tauxMoyen === null ? A_COMPLETER : tauxEng(analyse.tauxMoyen)}
            {analyse.tauxMoyen !== null && <small>sur {analyse.nombreAvecTaux} publication(s)</small>}
          </dd>
        </div>
        <div>
          <dt>Comparé à</dt>
          <dd>{analyse.pageComparee ?? A_COMPLETER}</dd>
        </div>
      </dl>

      <h4>Sa meilleure publication saisie</h4>
      {meilleure ? (
        <div className="analyse-meilleure">
          <p>
            <strong>
              {meilleure.critere === 'taux'
                ? `${tauxEng(meilleure.valeur)} d’engagement`
                : `${nombre(meilleure.valeur)} réactions et commentaires`}
            </strong>
            {' · '}
            {meilleure.format ?? A_COMPLETER}
            {meilleure.critere === 'reactions_commentaires' && <> · pas de taux calculable : abonnés au moment ou partages manquants</>}
          </p>
          <p className="discret">{meilleure.accroche ?? A_COMPLETER}</p>
          {url && (
            <a className="lien-discret" href={url} target="_blank" rel="noreferrer">
              Voir sur Facebook
            </a>
          )}
        </div>
      ) : (
        <p className="discret">{A_COMPLETER} : ajoutez ses publications pour voir sa meilleure.</p>
      )}

      <h4>Ce qu’on peut copier ou améliorer</h4>
      {analyse.pistes.length === 0 ? (
        <p className="discret">{A_COMPLETER} : aucune piste fiable pour l’instant.</p>
      ) : (
        <ul className="analyse-pistes">
          {analyse.pistes.map((p) => (
            <li key={p.titre} className={`piste ${p.genre}`}>
              <span className="piste-genre">{LIBELLE_GENRE[p.genre]}</span>
              <div>
                <strong>{p.titre}</strong>
                <p>{p.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {analyse.manques.length > 0 && (
        <ul className="analyse-manques" aria-label="Ce qui manque">
          {analyse.manques.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
