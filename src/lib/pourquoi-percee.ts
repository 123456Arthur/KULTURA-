// Pourquoi une publication a performé : règles explicables, sans appel réseau.
// Chaque constat est chiffré. Une comparaison sans assez de publications de référence est marquée « À compléter »,
// jamais calculée à partir de rien. Les comparaisons se font sur le taux d'engagement, pas sur les chiffres bruts.
import { JOURS } from './analyse';
import { FACTEUR_IMAGE_ABSENTE, facteursImage, type OrigineImage, type StatsImage } from './image-facteurs';

/** Image analysée d’une publication : ses mesures et d’où elle vient (miniature Meta ou capture importée). */
export interface ImageAnalysee {
  stats: StatsImage;
  origine: OrigineImage;
}

const FUSEAU = 'Indian/Antananarivo';
const MIN_REFERENCE = 5; // publications de référence nécessaires pour un verdict
const MIN_CRENEAU = 3; // publications nécessaires dans un créneau (heure, jour, format) pour le comparer
const PERCEE = 1.5; // taux ≥ 1,5 × médiane de la page
const SOUS_MOYENNE = 0.75; // taux < 0,75 × médiane de la page

export type StatutFacteur = 'atout' | 'point_faible' | 'neutre' | 'a_completer';
export type Verdict = 'percee' | 'au_niveau' | 'sous_la_moyenne' | 'a_completer';

export interface Facteur {
  cle: string;
  nom: string;
  statut: StatutFacteur;
  constat: string;
  conseil: string | null;
}

export interface EntreePublication {
  format: string | null;
  legende: string | null;
  publieLe: Date;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  /** Taux d'engagement en fraction (0,25 = 25 %). */
  taux: number | null;
}

export interface LignePourReference {
  publieLe: Date;
  format: string | null;
  taux: number;
}

export interface Groupe {
  mediane: number;
  nombre: number;
}

export interface Reference {
  tauxMedian: number | null;
  nombre: number;
  parFormat: Map<string, Groupe>;
  parHeure: Map<number, Groupe>;
  parJour: Map<number, Groupe>;
}

export interface Analyse {
  verdict: Verdict;
  resume: string;
  facteurs: Facteur[];
  reference: { tauxMedian: number | null; nombre: number };
}

export function mediane(valeurs: number[]): number | null {
  if (valeurs.length === 0) return null;
  const tries = [...valeurs].sort((a, b) => a - b);
  const milieu = Math.floor(tries.length / 2);
  return tries.length % 2 === 1 ? tries[milieu]! : (tries[milieu - 1]! + tries[milieu]!) / 2;
}

const JOURS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Heure et jour de la semaine à Madagascar (dimanche = 0), quel que soit le fuseau du serveur. */
function partsLocaux(d: Date): { heure: number; jour: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: FUSEAU,
    hourCycle: 'h23',
    hour: '2-digit',
    weekday: 'short',
  }).formatToParts(d);
  const heure = Number(parts.find((p) => p.type === 'hour')?.value);
  const jour = JOURS_EN.indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '');
  return { heure, jour };
}

export function heureLocale(d: Date): number {
  return partsLocaux(d).heure;
}

export function jourLocal(d: Date): number {
  return partsLocaux(d).jour;
}

function regrouper<K>(lignes: LignePourReference[], cle: (l: LignePourReference) => K | null): Map<K, Groupe> {
  const par = new Map<K, number[]>();
  for (const l of lignes) {
    const k = cle(l);
    if (k === null) continue;
    par.set(k, [...(par.get(k) ?? []), l.taux]);
  }
  const resultat = new Map<K, Groupe>();
  for (const [k, valeurs] of par) resultat.set(k, { mediane: mediane(valeurs)!, nombre: valeurs.length });
  return resultat;
}

/** Référence d'une page : médiane du taux et médianes par format, par heure et par jour. */
export function construireReference(lignes: LignePourReference[]): Reference {
  return {
    tauxMedian: mediane(lignes.map((l) => l.taux)),
    nombre: lignes.length,
    parFormat: regrouper(lignes, (l) => l.format),
    parHeure: regrouper(lignes, (l) => heureLocale(l.publieLe)),
    parJour: regrouper(lignes, (l) => jourLocal(l.publieLe)),
  };
}

function pourcent(fraction: number): string {
  return `${(fraction * 100).toFixed(1).replace('.', ',')} %`;
}

/** Arrondi à six décimales : un rapport exact (1,5) ne doit pas devenir 1,4999… et perdre son verdict. */
function arrondir(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

function fois(ratio: number): string {
  return `${ratio.toFixed(1).replace('.', ',')} fois`;
}

function premiereLigne(legende: string | null): string {
  return (legende ?? '').split('\n').map((s) => s.trim()).find((s) => s.length > 0) ?? '';
}

function accroche(legende: string | null): Facteur {
  const debut = premiereLigne(legende);
  const base = { cle: 'accroche', nom: 'Accroche' };
  if (debut.length === 0) {
    return { ...base, statut: 'point_faible', constat: 'Aucun texte : l’image doit tout dire.', conseil: 'Ajoutez une première phrase qui donne envie de lire la suite.' };
  }
  if (debut.length > 120) {
    return { ...base, statut: 'point_faible', constat: `Première ligne de ${debut.length} caractères : Facebook la coupe sur mobile.`, conseil: 'Raccourcissez-la sous 100 caractères et gardez l’idée principale au début.' };
  }
  if (debut.length < 15) {
    return { ...base, statut: 'neutre', constat: `Accroche très courte (${debut.length} caractères).`, conseil: 'Ajoutez un élément concret : un chiffre, un nom ou une question.' };
  }
  const accrocheForte = /\?|\d/.test(debut);
  if (accrocheForte) {
    return { ...base, statut: 'atout', constat: `Accroche lisible sur mobile (${debut.length} caractères), avec une question ou un chiffre.`, conseil: null };
  }
  return { ...base, statut: 'neutre', constat: `Accroche lisible (${debut.length} caractères), sans question ni chiffre.`, conseil: 'Une question ou un chiffre précis peut l’accrocher davantage.' };
}

function longueurLegende(legende: string | null): Facteur {
  const longueur = (legende ?? '').trim().length;
  const base = { cle: 'legende', nom: 'Longueur de la légende' };
  if (longueur === 0) return { ...base, statut: 'neutre', constat: 'Pas de légende.', conseil: null };
  if (longueur < 40) {
    return { ...base, statut: 'point_faible', constat: `Légende très courte (${longueur} caractères) : peu de contexte.`, conseil: 'Ajoutez une phrase de contexte ou un détail concret.' };
  }
  if (longueur > 1000) {
    return { ...base, statut: 'point_faible', constat: `Légende longue (${longueur} caractères).`, conseil: 'Gardez l’essentiel dans les deux premières lignes, le reste ensuite.' };
  }
  return { ...base, statut: 'neutre', constat: `Longueur de légende adaptée (${longueur} caractères).`, conseil: null };
}

/** Consignes reconnues en français. Une question compte comme appel à l'action. */
const MOTIF_APPEL = /(commentez|commentaire|partagez|partager|dites[- ]nous|dites[- ]moi|écrivez|envoyez|inscrivez|inscription|réservez|contactez|cliquez|abonnez|identifiez|taguez|participez|donnez votre avis|votre avis|qu.en pensez|\?)/i;

function appelAction(legende: string | null): Facteur {
  const base = { cle: 'appel', nom: 'Appel à l’action' };
  const lignes = (legende ?? '').split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
  if (lignes.length === 0) {
    return { ...base, statut: 'point_faible', constat: 'Aucun appel à l’action.', conseil: 'Terminez par une consigne précise : commentez, partagez, cliquez sur le lien.' };
  }
  const fin = lignes.slice(-3).join('\n');
  if (MOTIF_APPEL.test(fin)) {
    return { ...base, statut: 'atout', constat: 'Appel à l’action en fin de texte.', conseil: null };
  }
  if (MOTIF_APPEL.test(lignes.join('\n'))) {
    return { ...base, statut: 'neutre', constat: 'Appel à l’action présent, mais pas en fin de texte.', conseil: 'Terminez par la consigne, pour que le lecteur sache quoi faire.' };
  }
  return { ...base, statut: 'point_faible', constat: 'Aucun appel à l’action reconnu (détection en français).', conseil: 'Terminez par une consigne précise : commentez, partagez, cliquez sur le lien.' };
}

function conversation(likes: number | null, comments: number | null): Facteur {
  const base = { cle: 'conversation', nom: 'Conversation' };
  if (likes === null || comments === null) {
    return { ...base, statut: 'a_completer', constat: 'Commentaires ou réactions indisponibles.', conseil: null };
  }
  if (comments >= 3) {
    return { ...base, statut: 'atout', constat: `${comments} commentaires : la publication lance la discussion.`, conseil: null };
  }
  if (likes >= 5 && comments === 0) {
    return { ...base, statut: 'point_faible', constat: `${likes} réactions, mais aucun commentaire.`, conseil: 'Posez une question directe à la fin pour ouvrir la discussion.' };
  }
  return { ...base, statut: 'neutre', constat: `${comments} commentaire(s), ${likes} réaction(s).`, conseil: null };
}

function comparaisonCreneau(
  cle: string,
  nom: string,
  creneau: string,
  groupe: Groupe | undefined,
  tauxMedian: number | null,
): Facteur {
  const base = { cle, nom };
  if (!groupe || groupe.nombre < MIN_CRENEAU || tauxMedian === null || tauxMedian <= 0) {
    return { ...base, statut: 'a_completer', constat: `Pas assez de publications ${creneau} pour comparer (il en faut ${MIN_CRENEAU}).`, conseil: null };
  }
  const ratio = arrondir(groupe.mediane / tauxMedian);
  const detail = `taux médian ${pourcent(groupe.mediane)} sur ${groupe.nombre} publications, contre ${pourcent(tauxMedian)} pour la page`;
  if (ratio >= 1.2) {
    return { ...base, statut: 'atout', constat: `Publiée ${creneau} : ce créneau fait mieux que la page (${detail}).`, conseil: null };
  }
  if (ratio <= 0.8) {
    return { ...base, statut: 'point_faible', constat: `Publiée ${creneau} : ce créneau fait moins bien que la page (${detail}).`, conseil: 'Testez un autre créneau sur les prochaines publications pour comparer.' };
  }
  return { ...base, statut: 'neutre', constat: `Publiée ${creneau}, dans la moyenne de la page (${detail}).`, conseil: null };
}

function hashtags(legende: string | null): Facteur {
  const n = (legende ?? '').match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  const base = { cle: 'hashtags', nom: 'Hashtags' };
  if (n > 5) {
    return { ...base, statut: 'point_faible', constat: `${n} hashtags : le texte se lit moins bien.`, conseil: 'Gardez-en deux ou trois, les plus précis.' };
  }
  return { ...base, statut: 'neutre', constat: `${n} hashtag(s).`, conseil: null };
}

function emojis(legende: string | null): Facteur {
  const n = (legende ?? '').match(/\p{Extended_Pictographic}/gu)?.length ?? 0;
  const base = { cle: 'emojis', nom: 'Emojis' };
  if (n > 10) {
    return { ...base, statut: 'point_faible', constat: `${n} emojis : beaucoup pour un texte informatif.`, conseil: 'Gardez-en un ou deux par idée forte.' };
  }
  return { ...base, statut: 'neutre', constat: `${n} emoji(s).`, conseil: null };
}

function verdictDe(taux: number | null, ref: Reference): { verdict: Verdict; ratio: number | null } {
  if (taux === null || ref.tauxMedian === null || ref.tauxMedian <= 0 || ref.nombre < MIN_REFERENCE) {
    return { verdict: 'a_completer', ratio: null };
  }
  const ratio = arrondir(taux / ref.tauxMedian);
  if (ratio >= PERCEE) return { verdict: 'percee', ratio };
  if (ratio < SOUS_MOYENNE) return { verdict: 'sous_la_moyenne', ratio };
  return { verdict: 'au_niveau', ratio };
}

/**
 * Analyse d'une publication par rapport aux autres publications de la même page.
 * Les facteurs neutres ne sont pas listés : seuls les atouts, les points faibles et les données à compléter le sont.
 */
export function analyserPublication(
  p: EntreePublication,
  ref: Reference,
  image: ImageAnalysee | null = null,
  options: { avecImage?: boolean } = {},
): Analyse {
  const { verdict, ratio } = verdictDe(p.taux, ref);
  const heure = heureLocale(p.publieLe);
  const jour = jourLocal(p.publieLe);

  const tous: Facteur[] = [
    accroche(p.legende),
    longueurLegende(p.legende),
    appelAction(p.legende),
    conversation(p.likes, p.comments),
    comparaisonCreneau('heure', 'Heure de publication', `à ${heure} h`, ref.parHeure.get(heure), ref.tauxMedian),
    comparaisonCreneau('jour', 'Jour de publication', `le ${JOURS[jour]}`, ref.parJour.get(jour), ref.tauxMedian),
    p.format === null
      ? { cle: 'format', nom: 'Format', statut: 'a_completer', constat: 'Format à compléter : comparaison impossible.', conseil: null }
      : comparaisonCreneau('format', 'Format', `au format ${p.format}`, ref.parFormat.get(p.format), ref.tauxMedian),
    hashtags(p.legende),
    emojis(p.legende),
    ...(options.avecImage === false ? [] : image ? facteursImage(image.stats, image.origine) : [FACTEUR_IMAGE_ABSENTE]),
  ];
  const facteurs = tous.filter((f) => f.statut !== 'neutre');

  const phrase = {
    percee: `Publication percée : ${fois(ratio ?? 0)} la médiane de la page.`,
    au_niveau: `Dans la moyenne de la page (${fois(ratio ?? 0)} la médiane).`,
    sous_la_moyenne: `Sous la moyenne de la page (${fois(ratio ?? 0)} la médiane).`,
    a_completer: `Pas encore assez de publications pour comparer (${MIN_REFERENCE} minimum).`,
  }[verdict];
  const atouts = facteurs.filter((f) => f.statut === 'atout').map((f) => f.nom.toLowerCase());
  const faibles = facteurs.filter((f) => f.statut === 'point_faible').map((f) => f.nom.toLowerCase());
  const resume = [
    phrase,
    atouts.length ? `Atouts : ${atouts.slice(0, 3).join(', ')}.` : null,
    faibles.length ? `À travailler : ${faibles.slice(0, 3).join(', ')}.` : null,
  ].filter(Boolean).join(' ');

  return {
    verdict,
    resume,
    facteurs,
    reference: { tauxMedian: ref.tauxMedian, nombre: ref.nombre },
  };
}
