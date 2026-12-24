// Parcours vers l’objectif : la piste de progression de la page, ses jalons (25, 50, 75 % et la cible),
// le curseur sur la position actuelle et l’échéance. Une valeur absente reste « À compléter »
// ou « Donnée indisponible ».
import type { ReactNode } from 'react';
import { A_COMPLETER, INDISPONIBLE, TZ, nombre } from '../api';

export type ObjectifParcours = {
  actuel: number | null;
  cible: number | null;
  progression: number | null;
  restant: number | null;
  dateCible: string | null;
  enRetard: boolean | null;
};

const JALONS = [25, 50, 75, 100];

const dateLongue = (iso: string | null) =>
  iso
    ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: TZ,
      })
    : A_COMPLETER;

export function Parcours({ objectif: o }: { objectif: ObjectifParcours }) {
  const sansCible = o.cible === null || o.cible <= 0;
  const sansAbonnes = o.actuel === null || o.progression === null;
  const atteint = !sansAbonnes && (o.restant === 0 || (o.progression !== null && o.progression >= 100));
  const position = o.progression === null ? 0 : Math.min(100, Math.max(0, o.progression));
  const valeurJalon = (j: number) => Math.round(((o.cible ?? 0) * j) / 100);
  const prochain =
    !sansCible && !sansAbonnes && !atteint
      ? JALONS.map((j) => ({ j, valeur: valeurJalon(j) })).find((x) => x.valeur > (o.actuel ?? 0))
      : undefined;

  let suite: ReactNode;
  if (sansCible) {
    suite = <>Cible : <strong>{A_COMPLETER}</strong></>;
  } else if (sansAbonnes) {
    suite = <>Abonnés : <strong>{INDISPONIBLE}</strong></>;
  } else if (prochain) {
    suite = (
      <>
        Prochain jalon : <strong>{nombre(prochain.valeur)}</strong> abonnés, encore{' '}
        <strong>{nombre(prochain.valeur - (o.actuel ?? 0))}</strong>
      </>
    );
  } else {
    suite = <strong>Objectif atteint</strong>;
  }

  const rythme =
    o.enRetard === null ? 'Statut : À compléter' : o.enRetard ? 'En retard au rythme actuel' : 'Dans les temps';

  return (
    <div className="parcours" aria-label="Parcours vers l’objectif">
      <div className="parcours-tete">
        <span className="parcours-titre">Parcours vers l’objectif</span>
        <span className="parcours-suite">{suite}</span>
      </div>
      <div
        className="parcours-piste"
        role="img"
        aria-label={sansAbonnes ? 'Progression : Donnée indisponible' : `Progression : ${nombre(Math.round(position))} % de la cible`}
      >
        <span className="parcours-plein" style={{ width: `${position}%` }} />
        {JALONS.map((j) => (
          <span key={j} className={`parcours-jalon${position >= j ? ' franchi' : ''}${j === 100 ? ' bout' : ''}`} style={{ left: `${j}%` }}>
            <span className="parcours-etiquette">
              {j === 100 ? 'Cible' : `${j} %`}
              {!sansCible && <small>{nombre(valeurJalon(j))}</small>}
            </span>
          </span>
        ))}
        {!sansAbonnes && (
          <span className={`parcours-curseur${position > 88 ? ' fin' : ''}`} style={{ left: `${position}%` }}>
            <span className="parcours-bulle">{nombre(o.actuel ?? 0)}</span>
          </span>
        )}
      </div>
      <div className="parcours-pied">
        <span>
          Échéance : <strong>{dateLongue(o.dateCible)}</strong>
        </span>
        <span>{rythme}</span>
      </div>
    </div>
  );
}
