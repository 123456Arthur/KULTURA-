// Évolution d’une publication : chaque mesure datée, la courbe du taux d’engagement et l’actualisation manuelle.
// Les valeurs que Meta ne fournit pas restent « Donnée indisponible » : jamais un 0 inventé.
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { A_COMPLETER, INDISPONIBLE, api, nombre, tauxEng } from './api';
import { libelleAge, libelleOrigine } from './lib/age';
import { dateHeure } from './lib/mesure';
import { useDonnees } from './ui';
import './evolution-publication.css';

export type MesureHistorique = {
  mesure_le: string;
  age_heures: number;
  origine: 'capture_36h' | 'import' | 'actualisation' | 'manuelle';
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
  reach: number | null;
  followers_at_capture: number | null;
  engagement_rate: number | null;
  denominateur_type: 'portee' | 'abonnes' | null;
  donnees_indisponibles: string[];
};

export type ReponseMesures = {
  publication: { id: string; published_at: string; actualisable: boolean };
  mesures: MesureHistorique[];
  prochaine_mesure_le: string | null;
  intervalle_heures: number | null;
};

const BASE_LIBELLE = { portee: 'sur la portée', abonnes: 'sur les abonnés' } as const;

const nombreOuNull = (v: number | null): string | null => (v === null ? null : nombre(v));

/** Pourquoi une valeur manque : Meta ne la fournit pas, ou elle n’a pas encore été lue. */
function manquantePour(m: MesureHistorique, cle: string): string {
  return m.donnees_indisponibles.includes(cle) ? INDISPONIBLE : A_COMPLETER;
}

function Chiffre({ libelle, valeur, manquant }: { libelle: string; valeur: string | null; manquant: string }) {
  return (
    <div className="evolution-chiffre">
      <div className="libelle">{libelle}</div>
      <div className="valeur">{valeur ?? <span className="manquant">{manquant}</span>}</div>
    </div>
  );
}

function Courbe({ points, base }: { points: { t: number; v: number }[]; base: 'portee' | 'abonnes' }) {
  const L = 320;
  const H = 96;
  const M = 12;
  const ts = points.map((p) => p.t);
  const vs = points.map((p) => p.v);
  const tMin = Math.min(...ts);
  const tMax = Math.max(...ts);
  const vMin = Math.min(...vs);
  const vMax = Math.max(...vs);
  const x = (t: number) => (tMax === tMin ? L / 2 : M + ((t - tMin) / (tMax - tMin)) * (L - 2 * M));
  const y = (v: number) => (vMax === vMin ? H / 2 : H - M - ((v - vMin) / (vMax - vMin)) * (H - 2 * M));
  const trace = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const dernier = points.length - 1;

  return (
    <figure className="evolution-courbe">
      <svg
        viewBox={`0 0 ${L} ${H}`}
        role="img"
        aria-label={`Taux d’engagement ${BASE_LIBELLE[base]} : de ${tauxEng(points[0].v)} à ${tauxEng(points[dernier].v)}`}
      >
        <line x1={M} x2={L - M} y1={H - M} y2={H - M} className="evolution-axe" />
        <path d={trace} className="evolution-trait" />
        {points.map((p, i) => (
          <circle
            key={p.t}
            cx={x(p.t)}
            cy={y(p.v)}
            r={i === dernier ? 4.5 : 3}
            className={i === dernier ? 'evolution-point evolution-point-dernier' : 'evolution-point'}
          />
        ))}
      </svg>
      <figcaption className="evolution-courbe-legende">
        <span className="evolution-courbe-titre">Taux d’engagement {BASE_LIBELLE[base]}</span>
        <span>Plus bas : {tauxEng(vMin)}</span>
        <span>Plus haut : {tauxEng(vMax)}</span>
      </figcaption>
    </figure>
  );
}

export function EvolutionPublication({ id, peutActualiser, onActualisee }: {
  id: string;
  peutActualiser: boolean;
  onActualisee: (mesure: MesureHistorique) => void;
}) {
  const { donnees, erreur, recharger } = useDonnees<ReponseMesures>(`/posts/${encodeURIComponent(id)}/mesures`);
  const [enCours, setEnCours] = useState(false);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [erreurAction, setErreurAction] = useState<string | null>(null);

  // Les mesures d’une autre publication ne doivent jamais rester affichées pendant le chargement.
  const pret = donnees && donnees.publication.id === id ? donnees : null;
  if (!pret) {
    return (
      <section className="evolution" aria-busy={!erreur}>
        <h3 className="evolution-titre">Évolution de la publication</h3>
        {erreur ? (
          <p className="evolution-erreur" role="alert">
            Évolution indisponible : {erreur}{' '}
            <button type="button" className="secondaire" onClick={recharger}>Réessayer</button>
          </p>
        ) : (
          <p className="discret">Chargement de l’évolution…</p>
        )}
      </section>
    );
  }

  const { publication, mesures, prochaine_mesure_le: prochaine } = pret;
  const derniere = mesures.length > 0 ? mesures[mesures.length - 1] : null;
  // La courbe ne mêle jamais deux bases : elle suit la base de la dernière mesure.
  const base = derniere?.denominateur_type ?? null;
  const points = base
    ? mesures
        .filter((m) => m.engagement_rate !== null && m.denominateur_type === base)
        .map((m) => ({ t: new Date(m.mesure_le).getTime(), v: Number(m.engagement_rate) }))
    : [];

  const phrase = !publication.actualisable
    ? 'Actualisation automatique indisponible : la page n’est pas encore reliée à Meta.'
    : !derniere
      ? 'Aucune mesure pour l’instant : la capture a lieu 36 h après la publication.'
      : prochaine && new Date(prochaine).getTime() <= Date.now()
        ? 'Actualisation due : elle sera prise en compte à la prochaine collecte.'
        : prochaine
          ? `Prochaine actualisation automatique : ${dateHeure(new Date(prochaine))}.`
          : '';

  async function actualiser() {
    setEnCours(true);
    setConfirmation(null);
    setErreurAction(null);
    try {
      const { mesure } = await api<{ mesure: MesureHistorique }>(
        `/posts/${encodeURIComponent(id)}/actualiser`,
        { method: 'POST' },
      );
      setConfirmation(`Publication actualisée : mesure du ${dateHeure(new Date(mesure.mesure_le))}.`);
      onActualisee(mesure);
      recharger();
    } catch (e) {
      setErreurAction((e as Error).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <section className="evolution" aria-labelledby={`evolution-${id}`}>
      <div className="evolution-entete">
        <div>
          <p className="eyebrow">Dans le temps</p>
          <h3 className="evolution-titre" id={`evolution-${id}`}>Évolution de la publication</h3>
          <p className="evolution-resume">
            {derniere ? (
              <>
                Dernière mesure : <strong>{dateHeure(new Date(derniere.mesure_le))}</strong>, {libelleAge(derniere.age_heures)} après la publication · {libelleOrigine(derniere.origine)}
              </>
            ) : (
              'Aucune mesure pour l’instant.'
            )}
          </p>
        </div>
        {peutActualiser && publication.actualisable && (
          <button type="button" className="secondaire evolution-action" onClick={actualiser} disabled={enCours}>
            <RefreshCw size={16} aria-hidden="true" className={enCours ? 'tourne' : undefined} />
            {enCours ? 'Actualisation…' : 'Actualiser'}
          </button>
        )}
      </div>

      {phrase && <p className="evolution-prochaine">{phrase}</p>}
      {confirmation && <p className="evolution-confirmation" role="status">{confirmation}</p>}
      {erreurAction && <p className="evolution-erreur" role="alert">{erreurAction}</p>}

      {base && points.length >= 2 && <Courbe points={points} base={base} />}
      {mesures.length === 1 && (
        <p className="discret evolution-prochaine">L’évolution se dessinera à partir de la deuxième mesure.</p>
      )}

      {mesures.length > 0 && (
        <ol className="evolution-liste" aria-label="Mesures, de la plus récente à la plus ancienne">
          {[...mesures].reverse().map((m) => (
            <li className="evolution-ligne" key={m.mesure_le}>
              <div className="evolution-ligne-entete">
                <strong>{dateHeure(new Date(m.mesure_le))}</strong>
                <span className="evolution-age">{libelleAge(m.age_heures)} après la publication</span>
                <span className={`evolution-origine ${m.origine}`}>{libelleOrigine(m.origine)}</span>
              </div>
              <div className="evolution-chiffres">
                <Chiffre libelle="J’aime" valeur={nombreOuNull(m.likes)} manquant={manquantePour(m, 'likes')} />
                <Chiffre libelle="Commentaires" valeur={nombreOuNull(m.comments)} manquant={manquantePour(m, 'comments')} />
                <Chiffre libelle="Partages" valeur={nombreOuNull(m.shares)} manquant={manquantePour(m, 'shares')} />
                <Chiffre libelle="Vues" valeur={nombreOuNull(m.views)} manquant={manquantePour(m, 'views')} />
                <Chiffre libelle="Portée" valeur={nombreOuNull(m.reach)} manquant={manquantePour(m, 'reach')} />
                <Chiffre
                  libelle="Engagement"
                  valeur={m.engagement_rate === null ? null : tauxEng(m.engagement_rate)}
                  manquant={A_COMPLETER}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
