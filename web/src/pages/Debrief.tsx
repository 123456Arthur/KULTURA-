// Débrief de la semaine : pour chaque page, les abonnés gagnés contre l'objectif de la semaine,
// l'historique des 6 semaines précédentes, le volume et les formats publiés, et la meilleure publication.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { A_COMPLETER } from '../api';
import { ImagePublication } from '../Galerie';
import { Avatar, Chargement, Entete, Erreur, Vide, palette, useDonnees } from '../ui';
import './debrief.css';

type Verdict = 'gagnee' | 'moitie' | 'perdue' | 'atteint' | 'a_completer';
type Semaine = {
  lundi: string; dimanche: string; enCours: boolean; joursComptes: number;
  depart: number | null; arrivee: number | null; gain: number | null; objectif: number | null; ratio: number | null; verdict: Verdict;
};
type Meilleure = {
  id: string; jour: string; heure: number; format: string | null; score: number | null; partages: number | null;
  accroche: string | null; lien: string | null; aPhoto: boolean; fois: number | null;
};
type PageDebrief = {
  code: string;
  nom: string;
  aPhotoProfil: boolean;
  resultat: Semaine;
  bilan: {
    total: number; reels: number; albums: number; liens: number; mesurees: number; partages: number | null; partagesConnus: number;
    medianeSemaine: number | null; medianeReference: number | null; meilleure: Meilleure | null;
  };
  historique: Semaine[];
  cadence: { min: number; max: number };
  /** Publications prévues par le programme fixé de la semaine ; null si la semaine n'avait pas de programme enregistré. */
  prevu: number | null;
};
type Reponse = {
  aujourdHui: string; lundi: string; dimanche: string; enCours: boolean; semaines: string[];
  resume: { gagnees: number; moitie: number; perdues: number; aCompleter: number; total: number };
  pages: PageDebrief[];
};

export const VERDICT_SEMAINE: Record<Verdict, string> = {
  gagnee: 'Semaine tenue', moitie: 'À moitié', perdue: 'Semaine manquée', atteint: 'Cible atteinte', a_completer: A_COMPLETER,
};
const FORMAT: Record<string, string> = { photo: 'photo', 'vidéo': 'vidéo', video: 'vidéo', reel: 'Reel', carrousel: 'album', album: 'album', lien: 'lien', texte: 'texte' };

const fmt = (v: number, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const signe = (v: number) => (v > 0 ? `+${fmt(v)}` : v < 0 ? `−${fmt(Math.abs(v))}` : '0');
const date = (jour: string, o: Intl.DateTimeFormatOptions) => new Date(`${jour}T00:00:00Z`).toLocaleDateString('fr-FR', { ...o, timeZone: 'UTC' });

/** « du 21 au 27 décembre », « du 29 décembre au 4 janvier ». */
export function periodeCourte(lundi: string, dimanche: string): string {
  const memeMois = lundi.slice(0, 7) === dimanche.slice(0, 7);
  return `du ${date(lundi, memeMois ? { day: 'numeric' } : { day: 'numeric', month: 'long' })} au ${date(dimanche, { day: 'numeric', month: 'long' })}`;
}
const etiquetteSemaine = (lundi: string) => `${date(lundi, { day: 'numeric', month: 'short' })} – ${date(new Date(Date.parse(`${lundi}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10), { day: 'numeric', month: 'short' })}`;

export default function Debrief() {
  const [choix, setChoix] = useState<string | null>(null);
  const chemin = useMemo(() => (choix ? `/debrief?semaine=${choix}` : '/debrief'), [choix]);
  const { donnees: d, erreur } = useDonnees<Reponse>(chemin);
  const semaineAffichee = d && (!choix || d.lundi === choix) ? d : null;

  const titre = semaineAffichee
    ? `${semaineAffichee.enCours ? 'Cette semaine' : `Semaine ${periodeCourte(semaineAffichee.lundi, semaineAffichee.dimanche)}`} : `
      + `${semaineAffichee.resume.gagnees} page${semaineAffichee.resume.gagnees > 1 ? 's' : ''} sur ${semaineAffichee.resume.total} `
      + `${semaineAffichee.enCours ? 'dans les temps' : `${semaineAffichee.resume.gagnees > 1 ? 'ont' : 'a'} tenu l’objectif`}`
    : 'Débrief de la semaine';

  return (
    <div className="deb">
      <Entete
        eyebrow="Débrief de la semaine"
        titre={titre}
        sous="Chaque lundi : ce que chaque page a gagné face à son objectif de la semaine, ce qu’elle a publié, et sa meilleure publication. Ensuite, le programme de la semaine qui vient."
      >
        <Link to="/semaine" className="bouton deb-suite">Programme de la semaine <ArrowUpRight aria-hidden="true" /></Link>
      </Entete>

      {d && (
        <div className="deb-semaines" role="group" aria-label="Choisir la semaine">
          {d.semaines.map((lundi, i) => {
            const actif = (choix ?? d.lundi) === lundi;
            return (
              <button key={lundi} type="button" className={`chip${actif ? ' actif' : ''}`} aria-pressed={actif} onClick={() => setChoix(lundi)}>
                {i === 0 ? 'Semaine en cours' : etiquetteSemaine(lundi)}
              </button>
            );
          })}
        </div>
      )}

      {erreur && <Erreur texte={erreur} />}
      {!semaineAffichee && !erreur && <Chargement n={3} />}

      {semaineAffichee && semaineAffichee.pages.length === 0 && <Vide titre="Aucune page configurée">Ajoutez une page dans Réglages.</Vide>}

      {semaineAffichee && semaineAffichee.pages.length > 0 && (
        <>
          <dl className="deb-resume" aria-label="Résumé de la semaine">
            <div className="v-gagnee"><dt>Semaine tenue</dt><dd>{semaineAffichee.resume.gagnees}</dd></div>
            <div className="v-moitie"><dt>À moitié</dt><dd>{semaineAffichee.resume.moitie}</dd></div>
            <div className="v-perdue"><dt>Semaine manquée</dt><dd>{semaineAffichee.resume.perdues}</dd></div>
            <div><dt>{A_COMPLETER}</dt><dd>{semaineAffichee.resume.aCompleter}</dd></div>
          </dl>

          <div className="deb-grille">
            {semaineAffichee.pages.map((p, i) => <CartePage key={p.code} p={p} rang={i} />)}
          </div>

          <p className="deb-note">
            Objectif de la semaine : les abonnés à gagner en 7 jours, au rythme régulier (le même gain chaque semaine) qui mène de l’effectif du dimanche précédent à la cible, à la date cible (Cap 2027) ; quand la semaine a un programme fixé, c’est l’objectif de ce programme. Une semaine en cours compare au prorata des jours écoulés. Médiane habituelle : réactions et commentaires des publications mesurées des 90 jours précédents (5 au moins).
          </p>
        </>
      )}
    </div>
  );
}

function CartePage({ p, rang }: { p: PageDebrief; rang: number }) {
  const r = p.resultat;
  const b = p.bilan;
  const m = b.meilleure;
  const part = r.ratio === null ? null : Math.max(0, r.ratio);
  // Le volume se juge sur le programme de la semaine (les paliers), pas sur la plage finale.
  const prevuAJour = p.prevu === null ? null : p.prevu * (r.enCours ? Math.min(7, r.joursComptes) / 7 : 1);
  const horsPlan = prevuAJour !== null && prevuAJour > 0 && (b.total > prevuAJour * 1.5 + 1 || b.total < prevuAJour * 0.5 - 1);
  return (
    <article className={`carte deb-carte v-${r.verdict}`} style={{ ...palette(p.code), animationDelay: `${Math.min(rang, 8) * 50}ms` }}>
      <header className="deb-tete">
        <Avatar code={p.code} nom={p.nom} src={p.aPhotoProfil ? `/api/medias/pages/${p.code}/profil` : null} />
        <div className="deb-titre">
          <h2>{p.nom}</h2>
          <Link to={`/pages/${p.code}`} className="lien-discret">Voir la fiche</Link>
        </div>
        <span className={`deb-verdict v-${r.verdict}`}>{VERDICT_SEMAINE[r.verdict]}</span>
      </header>

      <div className="deb-gain">
        <div>
          <span className="deb-libelle">Abonnés gagnés</span>
          <strong className="deb-chiffre">{r.gain === null ? A_COMPLETER : signe(r.gain)}</strong>
        </div>
        <div className="deb-objectif">
          <span className="deb-libelle">{r.enCours ? `Objectif à ce jour (${r.joursComptes} j)` : 'Objectif de la semaine'}</span>
          <strong>{r.objectif === null ? A_COMPLETER : r.objectif === 0 ? 'Atteint' : `+${fmt(r.objectif)}`}</strong>
        </div>
      </div>
      {part !== null && (
        <div className="deb-jauge" role="img" aria-label={`${fmt(part * 100)} % de l’objectif de la semaine`}>
          <span style={{ width: `${Math.min(100, part * 100)}%` }} />
          <small>{fmt(part * 100)} % de l’objectif</small>
        </div>
      )}

      {b.total === 0 && (
        <p className="deb-vide" role="note">Aucune publication {r.enCours ? 'depuis lundi' : 'cette semaine'} : une semaine sans publication freine la croissance (Buffer 2026).</p>
      )}

      <Historique semaines={p.historique} />

      <dl className="deb-stats">
        <div className={horsPlan ? 'hors' : undefined}>
          <dt>Publications</dt>
          <dd>{fmt(b.total)}</dd>
          <small>{p.prevu !== null ? `prévu ${fmt(p.prevu)} au programme` : `plage visée ${p.cadence.min} à ${p.cadence.max}`}</small>
        </div>
        <div><dt>Reels</dt><dd>{fmt(b.reels)}</dd></div>
        <div><dt>Albums</dt><dd>{fmt(b.albums)}</dd></div>
        <div>
          <dt>Partages</dt>
          <dd>{b.partages === null ? A_COMPLETER : fmt(b.partages)}</dd>
          {b.partages !== null && b.partagesConnus < b.total && <small>sur {b.partagesConnus} mesurées</small>}
        </div>
        <div>
          <dt>Médiane</dt>
          <dd>{b.medianeSemaine === null ? A_COMPLETER : fmt(b.medianeSemaine, b.medianeSemaine % 1 ? 1 : 0)}</dd>
          <small>{b.medianeReference === null ? 'habituelle : À compléter' : `habituelle ${fmt(b.medianeReference, b.medianeReference % 1 ? 1 : 0)}`}</small>
        </div>
      </dl>

      <div className="deb-meilleure">
        <span className="deb-libelle">Meilleure publication</span>
        {m ? (
          <div className="deb-meilleure-corps">
            <div className="deb-vignette">
              <ImagePublication src={m.aPhoto ? `/api/medias/posts/${m.id}` : null} code={p.code} sansImage="Pas de photo" />
            </div>
            <div className="deb-meilleure-texte">
              <p className="deb-accroche">{m.accroche ? `« ${m.accroche} »` : A_COMPLETER}</p>
              <p className="deb-meta">
                <strong>{fmt(m.score ?? 0)}</strong> réactions et commentaires
                {m.fois !== null && <> · <strong>×{fmt(m.fois, m.fois >= 10 ? 0 : 1)}</strong> sa médiane</>}
              </p>
              <p className="deb-meta">
                {FORMAT[m.format ?? ''] ?? m.format ?? 'format à compléter'} · {date(m.jour, { weekday: 'short', day: 'numeric' })} à {m.heure} h
                {m.lien && <> · <a href={m.lien} target="_blank" rel="noopener noreferrer">voir sur Facebook</a></>}
              </p>
            </div>
          </div>
        ) : (
          <p className="discret">{b.total === 0 ? 'Aucune publication cette semaine.' : `${A_COMPLETER} : pas encore de publication mesurée (mesure 36 h après).`}</p>
        )}
      </div>
    </article>
  );
}

/** Les 6 semaines précédentes, comme des secteurs : vert = objectif tenu, or = au moins la moitié, terracotta = moins. */
function Historique({ semaines }: { semaines: Semaine[] }) {
  if (semaines.length === 0) return null;
  const tenues = semaines.filter((s) => s.verdict === 'gagnee' || s.verdict === 'atteint').length;
  return (
    <div className="deb-histo">
      <span className="deb-libelle">6 semaines précédentes · {tenues} tenue{tenues > 1 ? 's' : ''}</span>
      <ol aria-label="Historique des semaines">
        {semaines.map((s) => {
          const h = s.ratio === null ? 0 : Math.max(0.06, Math.min(1.5, Math.max(0, s.ratio)) / 1.5);
          return (
            <li key={s.lundi} className={`v-${s.verdict}`} title={`Semaine du ${date(s.lundi, { day: 'numeric', month: 'long' })} : ${s.gain === null ? A_COMPLETER : signe(s.gain)} pour un objectif de ${s.objectif === null ? A_COMPLETER : `+${fmt(s.objectif)}`}`}>
              <span className="deb-barre"><span style={{ height: `${h * 100}%` }} /></span>
              <small>{date(s.lundi, { day: 'numeric', month: 'numeric' })}</small>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
