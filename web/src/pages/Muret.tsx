// Muret des stands : la tour des 7 pages (rythme tenu, 7 derniers jours, 4 semaines) et le programme d'aujourd'hui.
// Une seule source pour le classement : la part du rythme requis tenue (Cap 2027), jamais la taille de la page.
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { A_COMPLETER, nombre, tauxEng } from '../api';
import { heureMadagascar } from '../lib/heure';
import { Avatar, palette } from '../ui';
import './muret.css';

export type VerdictCap = 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer';
type VerdictSemaine = 'gagnee' | 'moitie' | 'perdue' | 'atteint' | 'a_completer';
type Creneau = { heure: number | null; horaire: 'fixe' | 'libre' | 'a_completer'; format: string; sujet: string };
type CreneauDuJour = Creneau & { fait?: boolean; publieA?: string | null };

export type PageMuret = {
  code: string;
  nom: string;
  aPhotoProfil: boolean;
  actuel: number | null;
  cible: number | null;
  progression: number | null;
  requis: number | null;
  observe: number | null;
  verdict: VerdictCap;
  gain7: number | null;
  publications7: number;
  semaines: { lundi: string; verdict: VerdictSemaine; gain: number | null; objectif: number | null }[];
  priorite: string | null;
  /** Le constat chiffré du levier prioritaire (par exemple « 9,9 en moyenne »). */
  prioriteDetail?: string | null;
  aujourdhui: CreneauDuJour[];
  demain: Creneau[];
};
/** Engagement et note sur 100 de la page pour la période choisie (tableau de bord global). */
export type ResumePeriode = { engagement: number | null; score: number | null };
export type Muret = { aujourdHui: string; pages: PageMuret[] };

export const VERDICT_CAP: Record<VerdictCap, string> = {
  atteint: 'Objectif atteint', en_avance: 'En avance', dans_le_rythme: 'Dans le rythme',
  a_accelerer: 'À accélérer', en_retard: 'En retard', a_completer: A_COMPLETER,
};
const FORMAT: Record<string, string> = { reel: 'Reel', collaboration: 'Reel à deux', album: 'Album', photo: 'Photo' };

const fmt = (v: number, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const signe = (v: number) => (v > 0 ? `+${fmt(v)}` : v < 0 ? `−${fmt(Math.abs(v))}` : '0');
export const rythmeTenu = (p: Pick<PageMuret, 'requis' | 'observe'>) => (p.requis && p.observe !== null ? p.observe / p.requis : null);
/** Part du rythme tenue, avec son signe : une page qui perd des abonnés affiche un rythme négatif, jamais 0 %. */
export const texteRythme = (r: number) => `${r < 0 ? '−' : ''}${fmt(Math.abs(r) * 100)} %`;

/** Classement du muret : objectif atteint d'abord, puis la plus grande part du rythme requis ; sans rythme mesuré, à la fin. */
export function classerMuret(pages: PageMuret[]): PageMuret[] {
  return [...pages].sort((a, b) => {
    if (a.verdict === 'atteint' && b.verdict !== 'atteint') return -1;
    if (b.verdict === 'atteint' && a.verdict !== 'atteint') return 1;
    const ra = rythmeTenu(a);
    const rb = rythmeTenu(b);
    if (ra === null && rb === null) return a.nom.localeCompare(b.nom);
    if (ra === null) return 1;
    if (rb === null) return -1;
    return rb - ra;
  });
}

/** Heure actuelle à Madagascar (0 à 23). */

const joliDate = (jour: string) => new Date(`${jour}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export function TourMuret({ pages, resume, periode }: { pages: PageMuret[]; resume: Map<string, ResumePeriode>; periode: number }) {
  const classees = classerMuret(pages);
  return (
    <section className="mur-tour" aria-labelledby="mur-tour-titre">
      <header className="mur-tour-tete">
        <h2 id="mur-tour-titre">La course vers 2027</h2>
        <p>Classement par rythme tenu : les abonnés gagnés ces 30 derniers jours, rapportés à ceux qu’il faut gagner chaque mois pour atteindre la cible à temps. Engagement et note : {periode} derniers jours.</p>
      </header>
      <div className="mur-corps">
        <div className="mur-colonnes" aria-hidden="true">
          <span>Pos.</span><span>Page · note</span><span>Abonnés</span><span>7 jours</span>
          <span>Rythme tenu</span><span>Engagement ({periode} j)</span><span>4 semaines</span><span>État</span>
        </div>
        <ol className="mur-lignes">
          {classees.map((p, i) => {
            const r = rythmeTenu(p);
            const sens = p.verdict === 'atteint' ? 'bon' : r === null ? 'neutre' : r >= 0.9 ? 'bon' : r >= 0.5 ? 'moyen' : 'mauvais';
            const res = resume.get(p.code);
            const eng = res?.engagement ?? null;
            const note = res?.score ?? null;
            const rythme = p.verdict === 'atteint' ? 'Atteint' : r === null ? A_COMPLETER : texteRythme(r);
            return (
              <li key={p.code} style={{ ...palette(p.code), animationDelay: `${i * 55}ms` }}>
                <Link to={`/cap#cap-${p.code}`} className="mur-ligne" aria-label={`${i + 1}. ${p.nom} : rythme tenu ${rythme}, ${VERDICT_CAP[p.verdict]}`}>
                  <span className="mur-pos">{i + 1}</span>
                  <span className="mur-page">
                    <Avatar code={p.code} nom={p.nom} src={p.aPhotoProfil ? `/api/medias/pages/${p.code}/profil` : null} />
                    <span className="mur-identite">
                      <span className="mur-nom">{p.nom}</span>
                      <small className="mur-note">{note === null ? `Note : ${A_COMPLETER}` : `Note ${fmt(note)}/100`}</small>
                    </span>
                  </span>
                  <span className="mur-abonnes">
                    <strong>{p.actuel === null ? A_COMPLETER : nombre(p.actuel)}</strong>
                    {p.cible !== null && (
                      <span className="mur-piste" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(2, (p.progression ?? 0) * 100))}%` }} /></span>
                    )}
                    <small>{p.cible === null ? A_COMPLETER : `cible ${nombre(p.cible)}`}</small>
                  </span>
                  <span className="mur-7j">
                    <small className="mur-lib">7 jours</small>
                    <strong className={p.gain7 === null ? 'vide' : p.gain7 > 0 ? 'haut' : p.gain7 < 0 ? 'bas' : ''}>{p.gain7 === null ? A_COMPLETER : signe(p.gain7)}</strong>
                    <small>{fmt(p.publications7)} publications</small>
                  </span>
                  <span className={`mur-rythme ${sens}${r === null && p.verdict !== 'atteint' ? ' vide' : ''}`}>
                    <b>{rythme}</b>
                    <small className="mur-lib">rythme tenu</small>
                  </span>
                  <span className="mur-eng">
                    <small className="mur-lib">Engagement</small>
                    <b className={eng === null ? 'vide' : undefined}>{eng === null ? A_COMPLETER : tauxEng(eng)}</b>
                  </span>
                  <span className="mur-secteurs">
                    {p.semaines.map((sem) => {
                      const texte = `Semaine du ${joliDate(sem.lundi)} : ${sem.gain === null ? A_COMPLETER : signe(sem.gain)} pour ${sem.objectif === null ? A_COMPLETER : `+${fmt(sem.objectif)}`}`;
                      return <i key={sem.lundi} className={`s-${sem.verdict}`} title={texte}><span className="sr-only">{texte}</span></i>;
                    })}
                  </span>
                  <span className={`mur-etat e-${p.verdict}`}>{VERDICT_CAP[p.verdict]}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="mur-legende">
        <span><i className="s-gagnee" /> semaine tenue</span>
        <span><i className="s-moitie" /> à moitié</span>
        <span><i className="s-perdue" /> manquée</span>
        <span>4 semaines = les 4 dernières semaines complètes, de la plus ancienne à la plus récente. Le détail de chaque semaine est dans le Débrief.</span>
      </p>
    </section>
  );
}

const creneauTexte = (c: Creneau) => `${c.heure === null ? 'Heure libre' : `${c.heure} h`} · ${FORMAT[c.format] ?? c.format}`;
const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function Aujourdhui({ muret }: { muret: Muret }) {
  const heure = heureMadagascar();
  const pages = classerMuret(muret.pages).reverse(); // les pages les plus en retard d'abord : c'est là que chaque publication compte
  // Prochain créneau : le premier qui n'est ni publié ni passé.
  const prochainDe = (p: PageMuret) => p.aujourdhui.find((c) => !c.fait && (c.heure === null || c.heure >= heure)) ?? null;
  // Quand plus aucune page n'a de créneau à venir aujourd'hui, la section passe à demain.
  const versDemain = pages.every((p) => prochainDe(p) === null) && pages.some((p) => p.demain.length > 0);
  const jourAffiche = versDemain ? ajouterUnJour(muret.aujourdHui) : muret.aujourdHui;
  const jour = majuscule(new Date(`${jourAffiche}T00:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }));
  return (
    <section className="auj" aria-labelledby="auj-titre">
      <header className="auj-tete">
        <div>
          <h2 id="auj-titre">{versDemain ? 'Demain' : 'Aujourd’hui'}</h2>
          <p>{jour} · d’après le programme de la semaine de chaque page, les pages les plus en retard d’abord.</p>
        </div>
        <Link to="/semaine" className="tb-tous">Programme complet <ArrowUpRight aria-hidden="true" /></Link>
      </header>
      <ul className="auj-liste">
        {pages.map((p) => {
          const creneaux: CreneauDuJour[] = versDemain ? p.demain : p.aujourdhui;
          const prochain = versDemain ? (p.demain[0] ?? null) : prochainDe(p);
          const suite = !versDemain && !prochain && p.demain[0] ? p.demain[0] : null;
          return (
            <li key={p.code} className="auj-page" style={palette(p.code)}>
              <Link to={`/semaine?page=${encodeURIComponent(p.code)}`} className="auj-lien">
                <span className="auj-nom"><i aria-hidden="true" />{p.nom}</span>
                <span className="auj-creneaux">
                  {creneaux.length === 0 && <em>{versDemain ? 'Aucune publication prévue demain' : 'Aucune publication prévue aujourd’hui'}</em>}
                  {creneaux.map((c, k) => {
                    const fait = !versDemain && c.fait === true;
                    const passe = !versDemain && !fait && c.heure !== null && c.heure < heure;
                    return (
                      <span
                        key={k}
                        className={`auj-creneau${fait ? ' fait' : ''}${passe ? ' passe' : ''}${c === prochain ? ' prochain' : ''}`}
                        title={fait && c.publieA ? `Publié à ${c.publieA}` : undefined}
                      >
                        {fait && <span aria-hidden="true">✓ </span>}
                        {creneauTexte(c)}
                        {fait && c.publieA ? <span className="sr-only"> : publié à {c.publieA}</span> : null}
                      </span>
                    );
                  })}
                </span>
                <span className="auj-prochain">
                  {prochain
                    ? <><b>{versDemain ? 'Pour commencer :' : 'Ensuite :'}</b> {prochain.sujet}</>
                    : suite
                      ? <><b>Journée terminée.</b> Demain, {creneauTexte(suite).toLowerCase()} : {suite.sujet}</>
                      : p.priorite ? `Priorité : ${p.priorite.toLowerCase()}` : ''}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ajouterUnJour(jour: string): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
