// Cap 2027 : le rythme d'abonnés qu'il faut tenir pour atteindre l'objectif de chaque page,
// le rythme réel, la projection, les paliers trimestriels et les leviers chiffrés, par ordre de priorité.
// Les pages sont comparées par leur écart au rythme requis, jamais par leur taille.
import { useEffect, useMemo, useState } from 'react';

/** Écran étroit (téléphone) : le graphique prend un format plus haut que large, pour garder des textes lisibles. */
function useEtroit(): boolean {
  const requete = '(max-width: 600px)';
  const [etroit, setEtroit] = useState(() => typeof window !== 'undefined' && window.matchMedia(requete).matches);
  useEffect(() => {
    const m = window.matchMedia(requete);
    const changer = () => setEtroit(m.matches);
    m.addEventListener('change', changer);
    return () => m.removeEventListener('change', changer);
  }, []);
  return etroit;
}
import { Link } from 'react-router-dom';
import { A_COMPLETER } from '../api';
import { Chargement, Entete, Erreur, Vide, palette, useDonnees } from '../ui';
import { useAncre } from '../lib/ancre';
import './cap2027.css';

type Point = { jour: string; abonnes: number };
type Verdict = 'atteint' | 'en_avance' | 'dans_le_rythme' | 'a_accelerer' | 'en_retard' | 'a_completer';
type Ambition = 'realiste' | 'ambitieux' | 'tres_ambitieux' | 'atteint' | 'a_completer';
type Levier = { id: string; niveau: 'alerte' | 'attention' | 'succes'; titre: string; constat: string; action: string; repere: string };
type Plan = {
  code: string;
  nom: string;
  actualite: boolean;
  objectif: {
    actuel: number | null; cible: number | null; dateCible: string | null; moisRestants: number | null;
    requis: number | null; observe: number | null; joursObserves: number; verdict: Verdict; ambition: Ambition;
    multiplicateur: number | null; projection: number | null; dateAtteinte: string | null; gainMensuelRequis: number | null;
    progression: number | null; paliers: Point[];
  };
  publication: {
    total: number; parSemaine: number; maxJour: number; maxSuiteSans: number; partEnRafale: number | null;
    formatsConnus: number; nbVideo: number; partVideo: number | null; albumsParSemaine: number; nbLiens: number;
    partReprises: number | null; nbAppats: number;
  };
  cadenceConseillee: { min: number; max: number };
  partVideoConseillee: { min: number; max: number };
  leviers: Levier[];
  trajectoire: { observe: Point[]; requis: Point[]; projection: Point[] };
};
type Reponse = { aujourdHui: string; plans: Plan[] };

const VERDICT: Record<Verdict, string> = {
  atteint: 'Objectif atteint', en_avance: 'En avance', dans_le_rythme: 'Dans le rythme',
  a_accelerer: 'À accélérer', en_retard: 'En retard', a_completer: A_COMPLETER,
};
const AMBITION: Record<Ambition, string> = {
  realiste: 'Objectif réaliste', ambitieux: 'Objectif ambitieux', tres_ambitieux: 'Objectif très ambitieux',
  atteint: 'Objectif atteint', a_completer: A_COMPLETER,
};
const NIVEAU: Record<Levier['niveau'], string> = { alerte: 'Priorité', attention: 'À améliorer', succes: 'Acquis' };

const fmt = (v: number, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const pctTexte = (v: number | null, d = 1) => (v === null ? A_COMPLETER : `${fmt(v * 100, d)} %`);
/** Abonnés par mois, avec leur signe : « +359 », « −12 ». */
const parMois = (v: number | null) => (v === null ? A_COMPLETER : `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.round(Math.abs(v)))}`);
const moisCourt = (jour: string) => new Date(`${jour}T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateFr = (jour: string | null) => (jour ? new Date(`${jour}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : A_COMPLETER);
const ratio = (p: Plan) => (p.objectif.requis && p.objectif.observe !== null ? p.objectif.observe / p.objectif.requis : null);

/** Part du rythme requis réellement tenue : 100 % = exactement dans le rythme. C'est la mesure du classement. */
function tenuTexte(p: Plan): string {
  if (p.objectif.verdict === 'atteint') return 'Atteint';
  const r = ratio(p);
  // Une page qui perd des abonnés a un rythme négatif : on l'affiche tel quel, jamais 0 %.
  return r === null ? A_COMPLETER : `${r < 0 ? '−' : ''}${fmt(Math.abs(r) * 100)} %`;
}

export default function Cap2027() {
  const { donnees, erreur } = useDonnees<Reponse>('/objectifs');
  useAncre(Boolean(donnees));
  const classes = useMemo(() => {
    if (!donnees) return [];
    return [...donnees.plans].sort((a, b) => {
      const ra = ratio(a); const rb = ratio(b);
      if (a.objectif.verdict === 'atteint') return -1;
      if (b.objectif.verdict === 'atteint') return 1;
      if (ra === null) return 1;
      if (rb === null) return -1;
      return rb - ra;
    });
  }, [donnees]);

  return (
    <div className="cap">
      <Entete
        eyebrow="Cap 2027"
        titre="Le rythme à tenir jusqu’à l’objectif"
        sous="Pour chaque page : les abonnés à gagner chaque mois pour atteindre la cible à l’échéance (le même nombre chaque mois), ceux gagnés ces 30 derniers jours, et ce qui freine. Les pages sont classées par la part du rythme requis qu’elles tiennent, pas par leur taille."
      />
      {erreur && <Erreur texte={erreur} />}
      {!donnees && !erreur && <Chargement n={3} />}
      {donnees && donnees.plans.length === 0 && <Vide titre="Aucune page configurée">Ajoutez une page dans Réglages.</Vide>}

      {donnees && classes.length > 0 && (
        <>
          <section className="cap-tour" aria-label="Classement par écart au rythme requis">
            <div className="cap-tour-tete">
              <span>Pos.</span><span>Page</span><span>Requis / mois</span><span>Réel / mois</span><span>Rythme tenu</span><span className="cap-col-verdict">État</span>
            </div>
            <ol>
              {classes.map((p, i) => {
                const r = ratio(p);
                const sens = r === null ? 'neutre' : r >= 0.9 ? 'bon' : r >= 0.5 ? 'moyen' : 'mauvais';
                return (
                  <li key={p.code} style={{ ...palette(p.code), animationDelay: `${i * 45}ms` }}>
                    <a href={`#cap-${p.code}`} className="cap-tour-ligne">
                      <span className="cap-pos">{i + 1}</span>
                      <span className="cap-nom"><i aria-hidden="true" />{p.nom}</span>
                      <span className="cap-chiffre">{parMois(p.objectif.requis)}</span>
                      <span className="cap-chiffre">{parMois(p.objectif.observe)}</span>
                      <span className={`cap-ecart ${sens}`}>{tenuTexte(p)}</span>
                      <span className={`cap-verdict v-${p.objectif.verdict} cap-col-verdict`}>{VERDICT[p.objectif.verdict]}</span>
                    </a>
                  </li>
                );
              })}
            </ol>
            <p className="cap-tour-note">
              Rythme tenu = abonnés gagnés par mois ces 30 derniers jours, divisés par les abonnés à gagner chaque mois : 100 % veut dire exactement dans le rythme pour atteindre la cible à l’échéance, sans repousser l’effort à la fin. Rythme réel calculé sur les relevés d’abonnés des 30 derniers jours (14 jours au minimum).
            </p>
          </section>

          {classes.map((p) => <FichePage key={p.code} plan={p} aujourdHui={donnees.aujourdHui} />)}

          <p className="cap-sources">
            Repères : Meta, Transparency Center (recommandations, 2026) et annonces sur le contenu original (juillet 2025, mars 2026) ; Buffer, State of Social Media Engagement 2026 ; Socialinsider, Facebook benchmarks 2026 ; Rival IQ 2026. Ce sont des moyennes internationales : vos propres résultats, mesurés ici, priment.
          </p>
        </>
      )}
    </div>
  );
}

function FichePage({ plan: p, aujourdHui }: { plan: Plan; aujourdHui: string }) {
  const o = p.objectif;
  const pub = p.publication;
  return (
    <article className="carte cap-fiche" id={`cap-${p.code}`} style={palette(p.code)}>
      <header className="cap-fiche-tete">
        <div>
          <h2>{p.nom}</h2>
          <p className="discret">
            {AMBITION[o.ambition]}
            {o.multiplicateur !== null && o.multiplicateur > 1 && <> · encore ×{fmt(o.multiplicateur, 1)} à parcourir</>}
            {p.actualite && <> · page d’actualité</>}
          </p>
        </div>
        <div className="cap-fiche-actions">
          <span className={`cap-verdict v-${o.verdict}`}>{VERDICT[o.verdict]}</span>
          <Link to={`/semaine?page=${encodeURIComponent(p.code)}`} className="cap-lien-programme">Programme de la semaine →</Link>
        </div>
      </header>

      <div className="cap-chiffres">
        <Chiffre libelle="Abonnés" valeur={o.actuel === null ? A_COMPLETER : fmt(o.actuel)} detail={o.cible !== null ? `cible ${fmt(o.cible)}` : A_COMPLETER} />
        <Chiffre libelle="Requis par mois" valeur={parMois(o.requis)} detail={o.requis !== null ? 'abonnés nets, le même nombre chaque mois' : 'échéance ou cible à compléter'} />
        <Chiffre libelle="Réel par mois" valeur={parMois(o.observe)} detail={o.observe !== null ? `abonnés nets, sur ${o.joursObserves} jours` : 'il faut 14 jours de relevés'} />
        <Chiffre
          libelle={`Projection au ${dateFr(o.dateCible)}`}
          valeur={o.projection === null ? A_COMPLETER : fmt(o.projection)}
          detail={o.dateAtteinte && o.dateCible && o.dateAtteinte <= o.dateCible ? `cible atteinte vers le ${dateFr(o.dateAtteinte)}` : o.projection !== null && o.cible !== null ? `${fmt(Math.max(0, o.cible - o.projection))} de moins que la cible` : undefined}
        />
      </div>

      {o.progression !== null && (
        <div className="cap-progression" aria-label={`Progression vers la cible : ${fmt(o.progression * 100)} %`}>
          <span style={{ width: `${Math.max(2, o.progression * 100)}%` }} />
          <small>{fmt(o.progression * 100)} % de la cible</small>
        </div>
      )}

      <Trajectoire plan={p} aujourdHui={aujourdHui} />

      {o.paliers.length > 0 && (
        <div className="cap-paliers">
          <h3>Paliers à atteindre</h3>
          <ol>
            {o.paliers.map((pal) => (
              <li key={pal.jour}><span>{dateFr(pal.jour)}</span><strong>{fmt(pal.abonnes)}</strong></li>
            ))}
          </ol>
        </div>
      )}

      <div className="cap-jauges">
        <Jauge libelle="Publications par semaine" valeur={pub.parSemaine} plage={p.cadenceConseillee} max={Math.max(p.cadenceConseillee.max * 1.6, pub.parSemaine)} texte={fmt(pub.parSemaine, 1)} repere={`repère ${p.cadenceConseillee.min} à ${p.cadenceConseillee.max}`} />
        <Jauge libelle="Part de Reels" valeur={pub.partVideo === null ? null : pub.partVideo * 100} plage={{ min: p.partVideoConseillee.min * 100, max: p.partVideoConseillee.max * 100 }} max={100} texte={pctTexte(pub.partVideo, 0)} repere={`repère ${fmt(p.partVideoConseillee.min * 100)} à ${fmt(p.partVideoConseillee.max * 100)} %`} />
        <Jauge libelle="Albums par semaine" valeur={pub.albumsParSemaine} plage={{ min: 2, max: 7 }} max={Math.max(10, pub.albumsParSemaine)} texte={fmt(pub.albumsParSemaine, 1)} repere="repère 2 ou plus" plusEstMieux />
        <Jauge libelle="Publications en rafale" valeur={pub.partEnRafale === null ? null : pub.partEnRafale * 100} plage={{ min: 0, max: 20 }} max={100} texte={pctTexte(pub.partEnRafale, 0)} repere="plus de 2 dans la même heure ; repère : moins de 20 %" />
      </div>

      <div className="cap-leviers">
        <h3>Leviers, par ordre de priorité</h3>
        {p.leviers.length === 0 ? (
          <p className="discret">{A_COMPLETER} : pas encore assez de publications ou de relevés pour conclure.</p>
        ) : (
          <ol>
            {p.leviers.map((l) => (
              <li key={l.id} className={`cap-levier n-${l.niveau}`}>
                <span className="cap-levier-niveau">{NIVEAU[l.niveau]}</span>
                <div>
                  <strong>{l.titre}</strong>
                  <p>{l.constat}</p>
                  <p className="cap-levier-action"><b>À faire :</b> {l.action}</p>
                  <small>{l.repere}</small>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </article>
  );
}

function Chiffre({ libelle, valeur, detail }: { libelle: string; valeur: string; detail?: string }) {
  return (
    <div className="cap-chiffre-bloc">
      <span>{libelle}</span>
      <strong>{valeur}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

/** Barre avec la plage conseillée en fond : on voit tout de suite si la page est dedans, en dessous ou au-dessus. */
function Jauge({ libelle, valeur, plage, max, texte, repere, plusEstMieux = false }: {
  libelle: string; valeur: number | null; plage: { min: number; max: number }; max: number; texte: string; repere: string;
  /** Au-dessus de la plage reste une bonne valeur (albums) : elle s'affiche en vert. */
  plusEstMieux?: boolean;
}) {
  const echelle = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const dedans = valeur !== null && valeur >= plage.min && (plusEstMieux || valeur <= plage.max);
  return (
    <div className="cap-jauge">
      <div className="cap-jauge-tete"><span>{libelle}</span><strong className={valeur === null ? '' : dedans ? 'ok' : 'hors'}>{texte}</strong></div>
      <div className="cap-jauge-piste" aria-hidden="true">
        <span className="cap-jauge-plage" style={{ left: echelle(plage.min), width: `calc(${echelle(plage.max)} - ${echelle(plage.min)})` }} />
        {valeur !== null && <span className="cap-jauge-curseur" style={{ left: echelle(valeur) }} />}
      </div>
      <small>{repere}</small>
    </div>
  );
}

/** Trajectoire : relevés réels, chemin requis jusqu'à la cible, projection au rythme réel. */
function Trajectoire({ plan, aujourdHui }: { plan: Plan; aujourdHui: string }) {
  const { observe, requis, projection } = plan.trajectoire;
  const cible = plan.objectif.cible;
  const etroit = useEtroit();
  if (observe.length < 2 || requis.length === 0 || cible === null) {
    return <p className="discret cap-graphe-vide">{A_COMPLETER} : la trajectoire apparaît dès qu’il y a des relevés d’abonnés et une date cible.</p>;
  }
  const L = etroit ? 360 : 720; const H = etroit ? 240 : 230; const G = etroit ? 48 : 56; const D = 12; const HA = 16; const B = 30;
  const t = (j: string) => Date.parse(`${j}T00:00:00Z`);
  const x0 = t(observe[0]?.jour ?? aujourdHui);
  const x1 = t(requis[requis.length - 1]?.jour ?? aujourdHui);
  const tous = [...observe, ...requis, ...projection].map((p) => p.abonnes).concat(cible);
  const yMin = Math.min(...tous) * 0.96;
  const yMax = Math.max(...tous) * 1.03;
  const X = (j: string) => G + ((t(j) - x0) / Math.max(1, x1 - x0)) * (L - G - D);
  const Y = (v: number) => HA + (1 - (v - yMin) / Math.max(1, yMax - yMin)) * (H - HA - B);
  const chemin = (pts: Point[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.jour).toFixed(1)},${Y(p.abonnes).toFixed(1)}`).join(' ');
  const xAuj = X(aujourdHui);
  const fin = requis[requis.length - 1];
  const resume = `Trajectoire de ${plan.nom} : ${fmt(observe[observe.length - 1]?.abonnes ?? 0)} abonnés aujourd’hui, cible ${fmt(cible)} le ${dateFr(plan.objectif.dateCible)}`
    + (plan.objectif.projection !== null ? `, projection au rythme réel ${fmt(plan.objectif.projection)}.` : '.');

  return (
    <figure className="cap-graphe">
      <svg viewBox={`0 0 ${L} ${H}`} role="img" aria-label={resume}>
        {[0, 0.5, 1].map((f) => {
          const v = yMin + f * (yMax - yMin);
          return (
            <g key={f}>
              <line x1={G} x2={L - D} y1={Y(v)} y2={Y(v)} className="cap-g-grille" />
              <text x={G - 8} y={Y(v) + 4} textAnchor="end" className="cap-g-axe">{fmt(Math.round(v / 100) * 100)}</text>
            </g>
          );
        })}
        <line x1={G} x2={L - D} y1={Y(cible)} y2={Y(cible)} className="cap-g-cible" />
        <text x={L - D} y={Y(cible) - 6} textAnchor="end" className="cap-g-etiquette">Cible {fmt(cible)}</text>
        <line x1={xAuj} x2={xAuj} y1={HA} y2={H - B} className="cap-g-auj" />
        <text x={xAuj + 6} y={HA + 12} textAnchor="start" className="cap-g-etiquette">aujourd’hui</text>
        <text x={G} y={H - 10} textAnchor="start" className="cap-g-axe">{moisCourt(observe[0]?.jour ?? aujourdHui)}</text>
        {fin && <text x={L - D} y={H - 10} textAnchor="end" className="cap-g-axe">{moisCourt(fin.jour)}</text>}
        <path d={chemin(requis)} className="cap-g-requis" />
        {projection.length > 0 && <path d={chemin(projection)} className="cap-g-projection" />}
        <path d={chemin(observe)} className="cap-g-reel" />
      </svg>
      <figcaption>
        <span className="l-reel">Abonnés réels</span>
        <span className="l-requis">Chemin requis</span>
        {projection.length > 0 && <span className="l-projection">Projection au rythme réel</span>}
      </figcaption>
    </figure>
  );
}
