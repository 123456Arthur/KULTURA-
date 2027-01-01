import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CheckCheck, Clock, Heart, MessageCircle, Share2, Sparkles, Trophy } from 'lucide-react';
import { A_COMPLETER, INDISPONIBLE, dateLocale, nombre, pourcentage, tauxEng } from '../api';
import { estEnAttente, libelleManquant } from '../lib/mesure';
import { useCompteur } from '../lib/compteur';
import type { PageCarte } from '../CartePage';
import { Avatar, Chargement, Erreur, Photo, Statut, Vide, depuisJours, useDonnees } from '../ui';
import { BandeauCap } from './BandeauCap';
import './cap2027.css';
import { LIBELLES } from '../lib/alertes-libelles';

type Periode = 7 | 30 | 90;

type LigneGlobale = {
  code: string;
  publications: number;
  captures: number | string;
  engagement: number | null;
  score: number | null;
};

type Global = {
  totaux: { pages: number; pagesAvecAbonnes: number; abonnes: number | null; publications: number };
  pages: LigneGlobale[];
};

type Publication = {
  id: string;
  published_at: string;
  permalink: string | null;
  caption: string | null;
  format: string | null;
  a_photo: boolean;
  media_url: string | null;
  page_code: string;
  page_nom: string;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  engagement_rate: number | string | null;
  capture_status?: string | null;
  capture_due_at?: string | null;
};

type Top = {
  id: string;
  published_at: string;
  permalink: string | null;
  format: string | null;
  page_nom: string;
  page_code: string;
  a_photo: boolean;
  media_url: string | null;
  engagement_rate: number | string | null;
  explication: string;
};

type Alerte = {
  id: number;
  type: string;
  message: string;
  statut: string;
  created_at: string;
  page_code: string | null;
};

/** Les « publications fortes » sont des informations : elles figurent dans le classement, pas dans les points d’attention. */
const TYPES_SANS_ATTENTION = new Set(['publication_forte']);

function engagementTexte(v: number | string | null | undefined): string {
  return v === null || v === undefined ? INDISPONIBLE : tauxEng(v);
}

/**
 * Texte affiché tant qu’une publication n’a encore aucun chiffre : « Mesure prévue le 29/12 18:56 ».
 * Null une fois mesurée : une valeur absente alors est « Donnée indisponible », jamais « À compléter ».
 */
function mesureEnAttente(p: Publication, maintenant: number): string | null {
  if (p.likes !== null || p.engagement_rate !== null) return null;
  if (p.capture_status === 'echec_definitif') return 'Mesure non réalisée';
  if (!estEnAttente(p.capture_status)) return null;
  const libelle = libelleManquant({ statut: p.capture_status, echeance: p.capture_due_at, maintenant: new Date(maintenant) });
  return `Mesure ${libelle.charAt(0).toLowerCase()}${libelle.slice(1)}`;
}

/** Piste de progression façon course : plein dégradé vert, or, terracotta, et un repère à la position atteinte. */
function Piste({ valeur, libelle }: { valeur: number | null; libelle: string }) {
  const position = valeur === null ? 0 : Math.min(Math.max(valeur, 0), 100);
  return (
    <span className="tb-piste" role="img" aria-label={`${libelle} : ${valeur === null ? A_COMPLETER : pourcentage(valeur)}`}>
      <span className="tb-piste-plein" style={{ width: `${position}%` }} />
      {valeur !== null && <span className="tb-piste-tete" style={{ left: `${Math.min(Math.max(position, 1.5), 98.5)}%` }} />}
    </span>
  );
}

function CarteChiffre({ libelle, valeur, brut, detail, teinte, progression }: {
  libelle: string;
  valeur: string | null;
  /** Valeur numérique : le chiffre monte jusqu’à sa cible. Sans elle, la valeur texte s’affiche telle quelle. */
  brut?: number | null;
  detail: string;
  teinte: 'vert' | 'rouge' | 'or';
  progression?: number | null;
}) {
  const compte = useCompteur(brut ?? null);
  const texte = brut === undefined || brut === null ? valeur : nombre(compte ?? 0);
  const indisponible = texte === null || texte === INDISPONIBLE;
  return (
    <article className={`tb-kpi tb-teinte-${teinte}`}>
      <span className="tb-libelle">{libelle}</span>
      <span className={`tb-valeur${indisponible ? ' indisponible' : ''}`}>{texte ?? A_COMPLETER}</span>
      {progression !== undefined && <Piste valeur={progression} libelle={libelle} />}
      <span className="tb-detail">{detail}</span>
    </article>
  );
}

function CartePublication({ p, maintenant }: { p: Publication; maintenant: number }) {
  const attente = mesureEnAttente(p, maintenant);
  const manquant = attente ? A_COMPLETER : INDISPONIBLE;
  const stat = (v: number | null) => (v === null ? manquant : nombre(v));
  const photo = p.a_photo ? `/api/medias/posts/${p.id}` : null;
  const contenu = (
    <>
      <Photo src={photo} code={p.page_code} className="tb-pub-photo" />
      <div className="tb-pub-corps">
        <div className="tb-pub-tete">
          <span className="tag">{p.page_nom}</span>
          <span className="tag">{p.format ?? A_COMPLETER}</span>
        </div>
        <span className="tb-pub-date">{dateLocale(p.published_at)}</span>
        <p className="tb-pub-texte">{p.caption?.trim() ? p.caption : A_COMPLETER}</p>
        <div className="tb-pub-stats">
          <span title="Réactions"><Heart aria-hidden="true" /> {stat(p.likes)}</span>
          <span title="Commentaires"><MessageCircle aria-hidden="true" /> {stat(p.comments)}</span>
          <span title="Partages"><Share2 aria-hidden="true" /> {stat(p.shares)}</span>
        </div>
        {attente
          ? <span className="tb-pub-attente">{attente}</span>
          : <span className="tb-pub-taux">Engagement <strong>{engagementTexte(p.engagement_rate)}</strong></span>}
      </div>
    </>
  );
  return p.permalink
    ? <a href={p.permalink} target="_blank" rel="noreferrer" className="tb-pub">{contenu}</a>
    : <div className="tb-pub">{contenu}</div>;
}

function CarteTop({ t, rang }: { t: Top; rang: number }) {
  const photo = t.a_photo ? `/api/medias/posts/${t.id}` : null;
  return (
    <article className={`tb-top tb-top-${rang}`}>
      <Photo src={photo} code={t.page_code} className="tb-top-photo">
        <span className="tb-top-rang"><Trophy aria-hidden="true" /> N° {rang}</span>
      </Photo>
      <div className="tb-top-corps">
        <div className="tb-pub-tete">
          <span className="tag">{t.page_nom}</span>
          <span className="tag">{t.format ?? A_COMPLETER}</span>
        </div>
        <span className="tb-pub-date">{dateLocale(t.published_at)}</span>
        <span className="tb-top-taux">{engagementTexte(t.engagement_rate)} <small>d’engagement</small></span>
        <p className="tb-top-explication"><Sparkles aria-hidden="true" /> <span>{t.explication}</span></p>
        {t.permalink && (
          <a href={t.permalink} target="_blank" rel="noreferrer" className="tb-tous">Ouvrir la publication <ArrowUpRight aria-hidden="true" /></a>
        )}
      </div>
    </article>
  );
}

export default function Global() {
  const [jours, setJours] = useState<Periode>(30);
  const chemin = useMemo(() => `/dashboard/global?from=${encodeURIComponent(depuisJours(jours))}`, [jours]);
  const global = useDonnees<Global>(chemin);
  const pagesRes = useDonnees<PageCarte[]>('/pages');
  const recentes = useDonnees<Publication[]>('/posts?limite=8');
  const tops = useDonnees<Top[]>('/posts/top');
  const alertes = useDonnees<Alerte[]>('/alerts');

  const maintenant = Date.now();
  const erreur = global.erreur ?? pagesRes.erreur;
  const totaux = global.donnees?.totaux;
  const liste = pagesRes.donnees;
  const parCode = new Map((global.donnees?.pages ?? []).map((g) => [g.code, g] as const));

  const lignes = [...(liste ?? [])].sort((a, b) => (b.progression ?? -1) - (a.progression ?? -1));
  const cibleAvecDonnees = (liste ?? [])
    .filter((p) => p.followers_actuels !== null)
    .reduce((s, p) => s + p.followers_cibles, 0);
  const progressionGlobale = totaux && totaux.abonnes !== null && cibleAvecDonnees > 0
    ? (totaux.abonnes / cibleAvecDonnees) * 100 : null;
  const engagements = (global.donnees?.pages ?? []).map((g) => g.engagement).filter((v): v is number => v !== null);
  const engagementMoyen = engagements.length > 0 ? engagements.reduce((s, v) => s + v, 0) / engagements.length : null;
  const capturees = (global.donnees?.pages ?? []).reduce((s, g) => s + Number(g.captures), 0);
  const aMesurer = totaux ? Math.max(0, totaux.publications - capturees) : null;

  const alertesOuvertes = (alertes.donnees ?? [])
    .filter((a) => a.statut !== 'resolue' && !TYPES_SANS_ATTENTION.has(a.type));
  const collecteEnRetard = (alertes.donnees ?? []).some((a) => a.type === 'collecte_arretee');
  const derniere = recentes.donnees?.[0]?.published_at ?? null;
  const titre = liste ? `Tes ${liste.length} pages, à égalité` : 'Tes pages, à égalité';

  return (
    <div className="tb">
      <header className="tb-hero">
        <div className="tb-hero-haut">
          <div className="tb-hero-texte">
            <p className="tb-eyebrow">Tableau de bord</p>
            <h1 className="tb-titre">{titre}</h1>
            <p className="tb-sous">Comparaison par progression vers l’objectif et taux d’engagement, jamais par chiffres bruts seuls.</p>
          </div>
          <div className="filtres" role="group" aria-label="Période">
            {([7, 30, 90] as Periode[]).map((j) => (
              <button key={j} type="button" className={`chip${jours === j ? ' actif' : ''}`} aria-pressed={jours === j} onClick={() => setJours(j)}>
                {j} derniers jours
              </button>
            ))}
          </div>
        </div>
        <div className="tb-pastilles">
          {alertes.donnees && (
            <span className={`tb-pastille statut${collecteEnRetard ? ' alerte' : ''}`}>
              {collecteEnRetard ? 'Collecte en retard' : 'Collecte à jour'}
            </span>
          )}
          {derniere && (
            <span className="tb-pastille"><Clock aria-hidden="true" /> Dernière publication : {dateLocale(derniere)}</span>
          )}
          {alertesOuvertes.length > 0 && (
            <Link to="/alertes" className="tb-pastille alerte">
              {alertesOuvertes.length} point{alertesOuvertes.length > 1 ? 's' : ''} d’attention
            </Link>
          )}
        </div>
      </header>

      <BandeauCap />

      {erreur && <Erreur texte={erreur} />}
      {(!totaux || !liste) && !erreur && <Chargement n={4} />}

      {totaux && liste && (
        <>
          <section className="tb-kpis" aria-label="Chiffres clés">
            <CarteChiffre
              libelle="Abonnés"
              valeur={totaux.abonnes === null ? null : nombre(totaux.abonnes)}
              brut={totaux.abonnes}
              detail={`${cibleAvecDonnees > 0 ? `Objectif total : ${nombre(cibleAvecDonnees)}` : A_COMPLETER}${totaux.pagesAvecAbonnes < totaux.pages ? ` · ${totaux.pagesAvecAbonnes} page${totaux.pagesAvecAbonnes > 1 ? 's' : ''} sur ${totaux.pages}` : ''}`}
              teinte="vert"
              progression={progressionGlobale}
            />
            <CarteChiffre
              libelle="Publications"
              valeur={nombre(totaux.publications)}
              brut={totaux.publications}
              detail={`Sur les ${jours} derniers jours`}
              teinte="rouge"
            />
            <CarteChiffre
              libelle="Engagement moyen"
              valeur={engagementMoyen === null ? null : tauxEng(engagementMoyen)}
              detail="Moyenne des pages avec données"
              teinte="or"
            />
            <CarteChiffre
              libelle="À mesurer"
              valeur={aMesurer === null ? null : nombre(aMesurer)}
              brut={aMesurer}
              detail="Mesurées automatiquement 36 h après publication"
              teinte="vert"
            />
          </section>

          <section className="tb-bloc" aria-labelledby="tb-classement">
            <div className="tb-section-tete">
              <div>
                <h2 id="tb-classement">Classement des pages</h2>
                <p>Classées par progression vers l’objectif. Chaque ligne ouvre la fiche de la page.</p>
              </div>
            </div>
            {lignes.length === 0 ? (
              <Vide titre="Aucune page configurée">Les pages apparaîtront ici dès qu’elles sont ajoutées dans Réglages.</Vide>
            ) : (
              <ol className="tb-classement">
                {lignes.map((p, i) => {
                  const g = parCode.get(p.code);
                  return (
                    <li key={p.code}>
                      <Link to={`/pages/${p.code}`} className="tb-ligne">
                        <span className="tb-rang">{String(i + 1).padStart(2, '0')}</span>
                        <Avatar code={p.code} nom={p.nom} src={p.a_photo_profil ? `/api/medias/pages/${p.code}/profil` : null} />
                        <span className="tb-nom">
                          <strong>{p.nom}</strong>
                          <small>{p.domaine ?? A_COMPLETER}</small>
                        </span>
                        <span className="tb-progres">
                          {p.followers_actuels === null ? (
                            <>
                              <span className="tb-attente">{p.acces_configure ? 'Premier relevé en attente' : 'En attente d’accès'}</span>
                              <span className="tb-chiffres">
                                <span>Objectif</span>
                                <span>{nombre(p.followers_cibles)} abonnés</span>
                              </span>
                            </>
                          ) : (
                            <>
                              <Piste valeur={p.progression} libelle={p.nom} />
                              <span className="tb-chiffres">
                                <span>{p.progression == null ? A_COMPLETER : pourcentage(p.progression)}</span>
                                <span>{p.followers_actuels == null ? A_COMPLETER : nombre(p.followers_actuels)} / {nombre(p.followers_cibles)}</span>
                              </span>
                            </>
                          )}
                        </span>
                        <span className="tb-metriques">
                          <span><small>Engagement</small><strong className={g?.engagement == null ? 'indisponible' : undefined}>{g?.engagement == null ? A_COMPLETER : tauxEng(g.engagement)}</strong></span>
                          <span><small>Score</small><strong className={g?.score == null ? 'indisponible' : undefined}>{g?.score == null ? A_COMPLETER : `${g.score}/100`}</strong></span>
                        </span>
                        <Statut valeur={p.statut_objectif} />
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section className="tb-bloc" aria-labelledby="tb-recentes">
            <div className="tb-section-tete">
              <div>
                <h2 id="tb-recentes">Dernières publications</h2>
                <p>Photo, date, heure, format et chiffres. Une publication récente est mesurée 36 h après sa publication.</p>
              </div>
              <Link to="/publications" className="tb-tous">Toutes les publications <ArrowUpRight aria-hidden="true" /></Link>
            </div>
            {recentes.erreur && <Erreur texte={recentes.erreur} />}
            {!recentes.donnees && !recentes.erreur && <Chargement n={3} />}
            {recentes.donnees && recentes.donnees.length === 0 && (
              <Vide titre="Aucune publication pour l’instant">Les publications apparaissent automatiquement après la prochaine collecte.</Vide>
            )}
            {recentes.donnees && recentes.donnees.length > 0 && (
              <ul className="tb-defil">
                {recentes.donnees.map((p) => (
                  <li key={p.id}><CartePublication p={p} maintenant={maintenant} /></li>
                ))}
              </ul>
            )}
          </section>

          <section className="tb-bloc" aria-labelledby="tb-marquant">
            <div className="tb-section-tete">
              <div>
                <h2 id="tb-marquant">Ce qui a le plus marché</h2>
                <p>Classement par taux d’engagement, avec l’explication factuelle de chaque performance.</p>
              </div>
            </div>
            {tops.erreur && <Erreur texte={tops.erreur} />}
            {!tops.donnees && !tops.erreur && <Chargement n={2} />}
            {tops.donnees && tops.donnees.length === 0 && (
              <Vide titre="Pas encore de classement">Il faut des publications mesurées 36 h après leur publication.</Vide>
            )}
            {tops.donnees && tops.donnees.length > 0 && (
              <div className="tb-podium">
                {tops.donnees.slice(0, 3).map((t, i) => <CarteTop key={t.id} t={t} rang={i + 1} />)}
              </div>
            )}
          </section>

          <section className="tb-bloc" aria-labelledby="tb-attention">
            <div className="tb-section-tete">
              <div>
                <h2 id="tb-attention">Points d’attention</h2>
                <p>Ce qui demande une action. Une alerte se ferme toute seule quand la situation est réglée.</p>
              </div>
              <Link to="/alertes" className="tb-tous">Toutes les alertes <ArrowUpRight aria-hidden="true" /></Link>
            </div>
            {alertes.erreur && <Erreur texte={alertes.erreur} />}
            {alertes.donnees && alertesOuvertes.length === 0 && (
              <p className="tb-calme"><CheckCheck aria-hidden="true" /> Rien à signaler pour l’instant.</p>
            )}
            {alertesOuvertes.length > 0 && (
              <ul className="tb-attention">
                {alertesOuvertes.slice(0, 4).map((a) => (
                  <li key={a.id} className={['erreur_permission', 'collecte_echouee', 'collecte_arretee', 'base_expiration', 'base_pleine'].includes(a.type) ? 'haute' : ''}>
                    <AlertTriangle aria-hidden="true" />
                    <div>
                      <strong>{LIBELLES[a.type] ?? a.type}{a.page_code ? ` · ${a.page_code}` : ''}</strong>
                      <span>{a.message}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="tb-pied">
            Une valeur que Meta ne fournit pas s’affiche « Donnée indisponible », jamais 0. Une information manquante s’affiche « À compléter ».
          </p>
        </>
      )}
    </div>
  );
}
