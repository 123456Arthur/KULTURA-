// Programme de la semaine d'une page : du lundi au dimanche, l'heure, le format et le sujet à refaire,
// calculés sur les résultats de la page elle-même. Chaque créneau dit pourquoi (chiffre et source).
// Fonctions pures, sans base de données : testées unitairement. Rien d'inventé : sans donnée, « À compléter ».
import { ajouterJours } from './jours';

/** Tranches de 3 h (0, 3, …, 21) ; heureType : l'heure médiane des publications de la tranche. */
export type StatTranche = { debut: number; n: number; mediane: number | null; heureType?: number | null };
export type StatFormat = { format: string; n: number; mediane: number | null };
export type PublicationForte = {
  id: string; accroche: string; format: string | null; score: number; partages: number | null; lien: string | null; publieeAt: string;
};
export type FormatProgramme = 'reel' | 'collaboration' | 'album' | 'photo';

export type Creneau = {
  jour: string; // AAAA-MM-JJ
  jourNom: string;
  heure: number | null; // heure de Madagascar ; null si l'heure est libre ou « À compléter »
  /** fixe : tirée des données ; libre : plus de publications que de tranches fiables ; a_completer : aucune donnée. */
  horaire: 'fixe' | 'libre' | 'a_completer';
  format: FormatProgramme;
  sujet: string;
  inspiration: PublicationForte | null;
  pourquoi: string;
};

export type EntreeProgramme = {
  /** Lundi de la semaine à programmer ; par défaut, le lundi qui vient (ou aujourd'hui si c'est lundi). */
  lundi?: string;
  nom: string;
  aujourdHui: string;
  surLeCap: boolean;
  actualite: boolean;
  tresAmbitieux: boolean;
  /** Vidéos publiées par semaine en moyenne ces 4 dernières semaines (le Programme n'en demande jamais moins). */
  videosParSemaine?: number;
  actuel: number | null;
  /** Abonnés à gagner cette semaine au rythme régulier qui mène à la cible (rythme.ts) : même chiffre partout. */
  objectifSemaine: number | null;
  parSemaineActuel: number;
  cadence: { min: number; max: number };
  partenaire: string | null;
  /** Pages qui co-publient un Reel avec celle-ci cette semaine (elle est leur partenaire). */
  collaborationsRecues?: string[];
  /** Sujets déjà au programme de la semaine en cours : la semaine suivante en prend d'autres d'abord. */
  sujetsRecents?: string[];
  tranches: StatTranche[];
  formats: StatFormat[];
  fortes: PublicationForte[];
};

/** Version du calcul du programme : à augmenter quand les règles ou les textes changent. Une semaine déjà fixée
 *  garde ses jours passés et aujourd'hui ; ses jours à venir prennent la nouvelle version (voir chargerProgramme). */
export const VERSION_PROGRAMME = 5;

const JOURS_NOMS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
/** Ordre de répartition dans la semaine (0 = lundi) : les publications se répartissent, sans se serrer. */
const ORDRE_JOURS = [1, 4, 6, 2, 5, 0, 3];
const N_MIN_TRANCHE = 8;
const N_MIN_FORMAT = 8;

const fmt = (v: number, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Lundi de la semaine à programmer : aujourd'hui si c'est lundi, sinon le lundi qui vient. */
export function lundiAProgrammer(aujourdHui: string): string {
  const dow = new Date(`${aujourdHui}T00:00:00Z`).getUTCDay();
  return ajouterJours(aujourdHui, (8 - dow) % 7);
}

/** Publications à prévoir : dans la plage conseillée, en baissant par paliers quand la page publie beaucoup trop. */
export function publicationsAPrevoir(e: Pick<EntreeProgramme, 'surLeCap' | 'actualite' | 'parSemaineActuel' | 'cadence'>): number {
  const plafond = e.actualite ? 35 : 21; // 5 par jour pour l'actualité, 3 par jour sinon
  const actuel = Math.round(e.parSemaineActuel);
  if (actuel > e.cadence.max) {
    // Page en avance : essai à 3 (ou 5) par jour. Page en retard : moitié du volume, jamais sous la plage conseillée.
    return e.surLeCap ? Math.min(actuel, plafond) : Math.min(plafond, Math.max(e.cadence.max, Math.round(actuel / 2)));
  }
  return Math.max(e.cadence.min, actuel);
}

/** Reels de la semaine : un test de 2 (3 pour un objectif très ambitieux et au moins 14 publications), faisable seul.
 *  Une page qui publie déjà plus de vidéos garde son volume de vidéos (au plus la moitié de la semaine) : le
 *  Programme ne lui demande jamais moins de Reels qu'elle n'en fait. Le même chiffre pour le Programme et le Cap. */
export function reelsDeLaSemaine(total: number, tresAmbitieux: boolean, videosParSemaine = 0): number {
  const test = Math.min(total, tresAmbitieux && total >= 14 ? 3 : 2);
  const deja = Math.min(Math.round(videosParSemaine), Math.floor(total / 2));
  return Math.max(0, test, deja);
}

/** Sujet lié à une date ou à une fête (météo du jour, Noël, « 29 Novambra »…) : il ne se refait pas une autre semaine. */
const REGEX_DATE = new RegExp([
  String.raw`\b\d{1,2}\s*(?:/|-|\.)\s*\d{1,2}(?:\s*(?:/|-|\.)\s*\d{2,4})?\b`,
  String.raw`\b\d{1,2}(?:er)?\s+(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|janoary|febroary|martsa|aprily|mey|jona|jolay|aogositra|septambra|oktobra|novambra|desambra)\b`,
  String.raw`\b(?:noel|krismasy|reveillon|nouvel\s+an|bonne\s+annee|taom\s*-?\s*baovao|tratry\s+ny\s+taona|paques|paska|toetr[ay]?\s*'?\s*(?:ny\s+)?a?n?dro|andro\s+ratsy|rivo-?doza|cyclone|oram-?be|rivotra\s+mahery|fampitandremana\s+miloko|meteo|androany|anio|rahampitso|omaly|ce\s+soir|aujourd\s*'?\s*hui|demain|hier)\b`,
  String.raw`\b20[2-3]\d\b`,
].join('|'), 'i');
/** Texte comparable : lettres stylisées ramenées aux lettres normales, sans accents, apostrophes unifiées. */
function texteNormalise(texte: string): string {
  return texte.normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`´ʼ]/g, "'").toLowerCase();
}
export function estSujetDate(texte: string): boolean { return REGEX_DATE.test(texteNormalise(texte)); }
/** Clé d'un sujet : ses 28 premiers caractères de lettres et chiffres (deux publications du même sujet ne comptent qu'une fois). */
function cleSujet(texte: string): string {
  return texteNormalise(texte).replace(/[^a-z0-9]+/g, '').slice(0, 28);
}

/** Répartition des formats de la semaine. Les Reels restent en test (2 ou 3), faisables par une seule personne. */
export function melangeFormats(e: EntreeProgramme, total: number) {
  const reels = reelsDeLaSemaine(total, e.tresAmbitieux, e.videosParSemaine ?? 0);
  const album = e.formats.find((f) => /carrousel|album/i.test(f.format));
  const photo = e.formats.find((f) => f.format === 'photo');
  const albumsGagnent = album && photo && album.n >= N_MIN_FORMAT && photo.n >= N_MIN_FORMAT
    && album.mediane !== null && photo.mediane !== null && album.mediane >= 1.2 * photo.mediane;
  const base = e.actuel !== null && e.actuel < 10_000 ? 2 : 1;
  const albums = Math.min(total - reels, albumsGagnent ? Math.max(base, Math.round(total * 0.4)) : base);
  return { reels, albums, photos: Math.max(0, total - reels - albums), albumsGagnent: Boolean(albumsGagnent), album, photo };
}

/** Tranches horaires classées par médiane, avec assez de publications pour comparer. Comme pour les formats, une
 *  tranche ne passe devant une autre qu'avec 20 % d'écart : les tranches à moins de 20 % de la meilleure sont à
 *  égalité, et entre elles la plus utilisée (la mieux mesurée) passe d'abord. */
export function meilleuresTranches(tranches: StatTranche[]): StatTranche[] {
  const fiables = tranches.filter((t) => t.n >= N_MIN_TRANCHE && t.mediane !== null);
  const meilleure = Math.max(0, ...fiables.map((t) => t.mediane ?? 0));
  const enTete = (t: StatTranche) => (t.mediane ?? 0) * 1.2 >= meilleure;
  return fiables.sort((a, b) => Number(enTete(b)) - Number(enTete(a))
    || (enTete(a) ? b.n - a.n : (b.mediane ?? 0) - (a.mediane ?? 0)) || b.n - a.n);
}

/** Une heure se détache quand la meilleure tranche fait au moins 20 % de plus que la suivante. */
export function heuresSeDetachent(tranches: StatTranche[]): boolean {
  const t = meilleuresTranches(tranches);
  return t.length >= 2 && (t[0]?.mediane ?? 0) >= 1.2 * (t[1]?.mediane ?? 0);
}

export function construireProgramme(e: EntreeProgramme) {
  const lundi = e.lundi ?? lundiAProgrammer(e.aujourdHui);
  const total = publicationsAPrevoir(e);
  const mix = melangeFormats(e, total);
  const tranches = meilleuresTranches(e.tranches);
  const manques: string[] = [];
  if (tranches.length === 0) manques.push('Heures : À compléter (il faut au moins 8 publications mesurées dans une même tranche horaire).');
  if (e.fortes.length === 0) manques.push('Sujets à refaire : À compléter (pas encore de publication mesurée sur 60 jours).');

  // Publications par jour, réparties dans l'ordre ORDRE_JOURS.
  const parJour = Array.from({ length: 7 }, () => 0);
  for (let i = 0; i < total; i += 1) {
    const j = ORDRE_JOURS[i % 7] as number;
    parJour[j] = (parJour[j] ?? 0) + 1;
  }

  // Heure de chaque tranche : l'heure habituelle de la page dans la tranche, sauf si elle tombe à moins de 2 h
  // de l'heure d'une autre tranche ; alors le milieu de la tranche (les milieux sont à 3 h les uns des autres).
  const heureDe = new Map<StatTranche, number>();
  for (const t of tranches) heureDe.set(t, t.heureType ?? t.debut + 1);
  let conflit = true;
  while (conflit) {
    conflit = false;
    for (const a of tranches) for (const b of tranches) {
      if (a === b) continue;
      if (Math.abs((heureDe.get(a) as number) - (heureDe.get(b) as number)) < 2) {
        if (heureDe.get(a) !== a.debut + 1) { heureDe.set(a, a.debut + 1); conflit = true; }
        if (heureDe.get(b) !== b.debut + 1) { heureDe.set(b, b.debut + 1); conflit = true; }
      }
    }
  }

  // Créneaux : chaque publication d'un jour prend une tranche différente, la meilleure d'abord (2 h d'écart au moins).
  type Place = { jourIndex: number; rang: number; heure: number | null; tranche: StatTranche | null };
  const places: Place[] = [];
  parJour.forEach((n, jourIndex) => {
    for (let k = 0; k < n; k += 1) {
      // Plus de publications que de tranches fiables : l'heure reste libre, jamais deux fois la même.
      const tranche = k < tranches.length ? (tranches[k] as StatTranche) : null;
      // L'heure où la page publie le plus dans cette tranche (sinon le milieu de la tranche).
      const heure = tranche ? (heureDe.get(tranche) as number) : null;
      places.push({ jourIndex, rang: k, heure, tranche });
    }
  });

  // Formats : les Reels sur les meilleurs créneaux de jours bien répartis, puis les albums, puis les photos.
  const formatDe = new Map<Place, FormatProgramme>();
  const choisir = (nombre: number, format: FormatProgramme) => {
    const joursPris = new Set<number>();
    const libres = places.filter((p) => !formatDe.has(p))
      .sort((a, b) => a.rang - b.rang || ORDRE_JOURS.indexOf(a.jourIndex) - ORDRE_JOURS.indexOf(b.jourIndex));
    for (const p of libres) {
      if (nombre === 0) break;
      if (joursPris.has(p.jourIndex) && joursPris.size < 7 && libres.some((q) => !formatDe.has(q) && !joursPris.has(q.jourIndex))) continue;
      formatDe.set(p, format); joursPris.add(p.jourIndex); nombre -= 1;
    }
    for (const p of libres) { if (nombre === 0) break; if (!formatDe.has(p)) { formatDe.set(p, format); nombre -= 1; } }
  };
  choisir(mix.reels, 'reel');
  choisir(mix.albums, 'album');
  for (const p of places) if (!formatDe.has(p)) formatDe.set(p, 'photo');
  // Une page en retard co-publie un de ses Reels avec une grande page du groupe.
  if (e.partenaire) {
    const premierReel = places.find((p) => formatDe.get(p) === 'reel');
    if (premierReel) formatDe.set(premierReel, 'collaboration');
  }

  // Sujets : les publications fortes de la page (hors sujets datés), les meilleures sur les Reels d'abord.
  // Jamais deux fois le même sujet le même jour ; au plus deux fois par semaine ; sinon « À compléter ».
  const recents = new Set(e.sujetsRecents ?? []);
  const vus = new Set<string>();
  const fortes = [...e.fortes]
    .filter((f) => !estSujetDate(f.accroche))
    .sort((a, b) => Number(recents.has(a.id)) - Number(recents.has(b.id)) || b.score - a.score)
    .filter((f) => { const k = cleSujet(f.accroche); if (!k || vus.has(k)) return false; vus.add(k); return true; });
  const albumsForts = fortes.filter((f) => /carrousel|album/i.test(f.format ?? ''));
  const photosFortes = fortes.filter((f) => f.format === 'photo');
  const utilisations = new Map<string, number>();
  const joursDuSujet = new Map<string, Set<number>>();
  const prendre = (preferes: PublicationForte[], jourIndex: number): PublicationForte | null => {
    for (const max of [1, 2]) {
      for (const liste of [preferes, fortes]) {
        const f = liste.find((x) => (utilisations.get(x.id) ?? 0) < max && !joursDuSujet.get(x.id)?.has(jourIndex));
        if (f) {
          utilisations.set(f.id, (utilisations.get(f.id) ?? 0) + 1);
          const jours = joursDuSujet.get(f.id) ?? new Set<number>();
          jours.add(jourIndex);
          joursDuSujet.set(f.id, jours);
          return f;
        }
      }
    }
    return null;
  };
  const ordreFormat: Record<FormatProgramme, number> = { collaboration: 0, reel: 1, album: 2, photo: 3 };
  const inspirations = new Map<Place, PublicationForte | null>();
  for (const p of [...places].sort((a, b) => ordreFormat[formatDe.get(a) as FormatProgramme] - ordreFormat[formatDe.get(b) as FormatProgramme] || a.rang - b.rang || a.jourIndex - b.jourIndex)) {
    const f = formatDe.get(p) as FormatProgramme;
    inspirations.set(p, prendre(f === 'album' ? albumsForts : f === 'photo' ? photosFortes : fortes, p.jourIndex));
  }

  // Vidéos contre photos sur cette page (médianes, 90 jours, au moins 8 de chaque) : calculé, jamais supposé.
  const video = e.formats.find((f) => /vid[ée]o|reel/i.test(f.format));
  const photoStat = e.formats.find((f) => f.format === 'photo');
  const compareVideo = video && photoStat && video.n >= N_MIN_FORMAT && photoStat.n >= N_MIN_FORMAT && video.mediane !== null && photoStat.mediane !== null
    ? (video.mediane < photoStat.mediane
      ? `sur cette page, les vidéos font moins de réactions que les photos (médiane ${fmt(video.mediane, 1)} contre ${fmt(photoStat.mediane, 1)}), d’où le test`
      : `sur cette page, les vidéos font au moins autant de réactions que les photos (médiane ${fmt(video.mediane, 1)} contre ${fmt(photoStat.mediane, 1)})`)
    : 'pas encore assez de vidéos mesurées sur cette page pour comparer aux photos';

  const raisonFormat = (format: FormatProgramme): string => {
    if (format === 'reel' || format === 'collaboration') {
      const deja = Math.round(e.videosParSemaine ?? 0);
      return deja >= mix.reels
        ? `Reels : ${mix.reels} par semaine, votre volume de vidéos actuel (${deja} par semaine ces 4 dernières semaines) ; gardez-le et soignez la première seconde (Socialinsider 2026 : les Reels ont 4 à 6 fois plus de vues ; ${compareVideo}).`
        : `Test Reels : ${mix.reels} par semaine pendant 4 semaines, puis comparez les abonnés gagnés (Socialinsider 2026 : les Reels ont 4 à 6 fois plus de vues ; ${compareVideo}).`;
    }
    if (format === 'album') {
      return mix.albumsGagnent && mix.album && mix.photo
        ? `Album : médiane ${fmt(mix.album.mediane ?? 0, 1)} réactions et commentaires, contre ${fmt(mix.photo.mediane ?? 0, 1)} pour une photo, sur cette page (90 jours).`
        : e.actuel !== null && e.actuel < 10_000
          ? 'Album : le format le plus partagé sous 10 000 abonnés (Socialinsider 2026).'
          : 'Album : un même sujet en plusieurs photos, au lieu de plusieurs publications rapprochées.';
    }
    return 'Photo : le format de base de la page ; reprenez un sujet qui a déjà marché.';
  };

  const creneaux: Creneau[] = places.map((p) => {
    const format = formatDe.get(p) as FormatProgramme;
    const jour = ajouterJours(lundi, p.jourIndex);
    const inspiration = inspirations.get(p) ?? null;
    const accroche = inspiration ? `« ${inspiration.accroche} »` : null;
    const sujet = e.actualite && format !== 'collaboration'
      ? (format === 'reel'
        ? `Reel de 15 à 45 s sur l’actualité du jour${accroche ? `, un sujet du même genre que ${accroche}` : ''}, l’essentiel dans la première seconde et des sous-titres.`
        : format === 'album'
          ? `Album de 4 à 10 photos sur l’actualité du jour${accroche ? `, un sujet du même genre que ${accroche}` : ''}.`
          : `Photo sur l’actualité du jour${accroche ? `, un sujet du même genre que ${accroche}` : ''}.`)
      : format === 'collaboration'
      ? `Reel en collaboration avec ${e.partenaire} (co-publication Facebook) : un sujet qui parle aux deux publics${accroche ? `, par exemple dans l’esprit de ${accroche}` : ''}.`
      : format === 'reel'
        ? (accroche ? `Reel de 15 à 45 s qui refait ${accroche}, avec l’essentiel dans la première seconde et des sous-titres.` : 'Reel de 15 à 45 s : sujet À compléter.')
        : format === 'album'
          ? (accroche ? `Album de 4 à 10 photos sur le sujet de ${accroche}.` : 'Album de 4 à 10 photos : sujet À compléter.')
          : (accroche ? `Photo sur le sujet de ${accroche}, nouvelle version.` : 'Photo : sujet À compléter.');
    const quand = p.tranche
      ? `Entre ${p.tranche.debut} h et ${p.tranche.debut + 3} h : médiane ${fmt(p.tranche.mediane ?? 0, 1)} réactions et commentaires sur ${p.tranche.n} publications (90 jours).`
      : tranches.length > 0
        ? 'Heure libre : au moins 2 heures après la publication précédente.'
        : 'Heure : À compléter.';
    return {
      jour,
      jourNom: JOURS_NOMS[new Date(`${jour}T00:00:00Z`).getUTCDay()] as string,
      heure: p.heure,
      horaire: (p.heure !== null ? 'fixe' : tranches.length > 0 ? 'libre' : 'a_completer') as Creneau['horaire'],
      format,
      sujet,
      inspiration,
      pourquoi: `${quand} ${raisonFormat(format)}`,
    };
  }).sort((a, b) => a.jour.localeCompare(b.jour) || (a.heure ?? 0) - (b.heure ?? 0));

  const reperes: string[] = [];
  const actuel = Math.round(e.parSemaineActuel);
  if (total < actuel) {
    reperes.push(`Volume : ${total} publications cette semaine, contre ${actuel} par semaine en moyenne ces 4 dernières semaines ; au moins 2 heures d’écart entre deux (Buffer 2026 : la portée par publication baisse quand la fréquence monte).`);
  } else if (total > actuel) {
    reperes.push(`Volume : ${total} publications cette semaine, contre ${actuel} par semaine en moyenne ces 4 dernières semaines ; sans semaine vide (Buffer 2026 : une semaine sans publication freine la croissance).`);
  } else {
    reperes.push(`Volume : ${total} publications, comme ces 4 dernières semaines.`);
  }
  if (tranches.length >= 2 && !heuresSeDetachent(e.tranches)) {
    reperes.push('Heures : aucune tranche ne fait 20 % de réactions de plus qu’une autre sur 90 jours. Les heures retenues sont celles où la page publie le plus, pour garder des rendez-vous réguliers ; le moment compte moins que le sujet.');
  }
  if (e.collaborationsRecues && e.collaborationsRecues.length > 0) {
    const n = e.collaborationsRecues.length;
    reperes.push(`Collaborations : ${e.collaborationsRecues.join(', ')} vous ${n > 1 ? 'proposent chacune' : 'propose'} un Reel co-publié cette semaine ; acceptez l’invitation sur Facebook pour qu’il paraisse aussi sur votre page (${n} ${n > 1 ? 'publications' : 'publication'} en plus des ${total} prévues).`);
  }
  if (e.partenaire) reperes.push(`Collaboration : un Reel co-publié avec ${e.partenaire} pour toucher son public, sans remettre le même fichier en ligne (Meta rétrograde les doublons).`);
  reperes.push('Partages : c’est le signal que Meta regarde le plus ; préférez les contenus utiles à envoyer à quelqu’un (Meta, Transparency Center, 2026).');

  return {
    lundi,
    dimanche: ajouterJours(lundi, 6),
    total,
    reels: creneaux.filter((c) => c.format === 'reel' || c.format === 'collaboration').length,
    albums: creneaux.filter((c) => c.format === 'album').length,
    photos: creneaux.filter((c) => c.format === 'photo').length,
    abonnesSemaine: e.objectifSemaine,
    /** Vrai si la meilleure tranche fait au moins 20 % de plus que la suivante ; sinon les heures sont les plus utilisées. */
    heuresSeDetachent: heuresSeDetachent(e.tranches),
    /** Heures du programme, de la meilleure tranche à la moins bonne (celles que le Coach et les agents reprennent). */
    heures: tranches.slice(0, Math.max(0, ...parJour)).map((t) => heureDe.get(t) as number),
    creneaux,
    reperes,
    manques,
  };
}

export type Programme = ReturnType<typeof construireProgramme>;
