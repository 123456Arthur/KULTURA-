// Programme de la semaine d'une page : du lundi au dimanche, l'heure, le format et le sujet à refaire,
// calculés sur les résultats de la page elle-même. Chaque créneau dit pourquoi (chiffre et source).
// Fonctions pures, sans base de données : testées unitairement. Rien d'inventé : sans donnée, « À compléter ».
import { ajouterJours } from './analyse';

export type StatTranche = { debut: number; n: number; mediane: number | null }; // tranches de 3 h : 0, 3, …, 21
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
  nom: string;
  aujourdHui: string;
  surLeCap: boolean;
  actualite: boolean;
  tresAmbitieux: boolean;
  actuel: number | null;
  gainMensuelRequis: number | null;
  parSemaineActuel: number;
  cadence: { min: number; max: number };
  partenaire: string | null;
  tranches: StatTranche[];
  formats: StatFormat[];
  fortes: PublicationForte[];
};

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

/** Répartition des formats de la semaine. Les Reels restent en test (2 ou 3), faisables par une seule personne. */
export function melangeFormats(e: EntreeProgramme, total: number) {
  const reels = Math.min(total, e.tresAmbitieux && total >= 14 ? 3 : 2);
  const album = e.formats.find((f) => /carrousel|album/i.test(f.format));
  const photo = e.formats.find((f) => f.format === 'photo');
  const albumsGagnent = album && photo && album.n >= N_MIN_FORMAT && photo.n >= N_MIN_FORMAT
    && album.mediane !== null && photo.mediane !== null && album.mediane >= 1.2 * photo.mediane;
  const base = e.actuel !== null && e.actuel < 10_000 ? 2 : 1;
  const albums = Math.min(total - reels, albumsGagnent ? Math.max(base, Math.round(total * 0.4)) : base);
  return { reels, albums, photos: Math.max(0, total - reels - albums), albumsGagnent: Boolean(albumsGagnent), album, photo };
}

/** Tranches horaires classées par médiane, avec assez de publications pour comparer. */
export function meilleuresTranches(tranches: StatTranche[]): StatTranche[] {
  return tranches
    .filter((t) => t.n >= N_MIN_TRANCHE && t.mediane !== null)
    .sort((a, b) => (b.mediane ?? 0) - (a.mediane ?? 0) || b.n - a.n);
}

export function construireProgramme(e: EntreeProgramme) {
  const lundi = lundiAProgrammer(e.aujourdHui);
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

  // Créneaux : chaque publication d'un jour prend une tranche différente, la meilleure d'abord (3 h d'écart au moins).
  type Place = { jourIndex: number; rang: number; heure: number | null; tranche: StatTranche | null };
  const places: Place[] = [];
  parJour.forEach((n, jourIndex) => {
    for (let k = 0; k < n; k += 1) {
      // Plus de publications que de tranches fiables : l'heure reste libre, jamais deux fois la même.
      const tranche = k < tranches.length ? (tranches[k] as StatTranche) : null;
      places.push({ jourIndex, rang: k, heure: tranche ? tranche.debut + 1 : null, tranche });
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

  // Sujets : les publications fortes de la page, tournantes, par format quand c'est possible.
  const fortes = [...e.fortes].sort((a, b) => b.score - a.score);
  const albumsForts = fortes.filter((f) => /carrousel|album/i.test(f.format ?? ''));
  const photosFortes = fortes.filter((f) => f.format === 'photo');
  const curseurs = { reel: 0, album: 0, photo: 0 };
  const prendre = (liste: PublicationForte[], cle: 'reel' | 'album' | 'photo'): PublicationForte | null => {
    const source = liste.length > 0 ? liste : fortes;
    if (source.length === 0) return null;
    const f = source[curseurs[cle] % source.length] as PublicationForte;
    curseurs[cle] += 1;
    return f;
  };

  const raisonFormat = (format: FormatProgramme): string => {
    if (format === 'reel' || format === 'collaboration') {
      return 'Test Reels : 2 par semaine pendant 4 semaines, puis comparez les abonnés gagnés (Socialinsider 2026 : les Reels ont 4 à 6 fois plus de vues ; sur cette page, les vidéos font moins de réactions que les photos, d’où le test).';
    }
    if (format === 'album') {
      return mix.albumsGagnent && mix.album && mix.photo
        ? `Album : médiane ${fmt(mix.album.mediane ?? 0, 1)} réactions et commentaires, contre ${fmt(mix.photo.mediane ?? 0, 1)} pour une photo, sur cette page (90 jours).`
        : 'Album : le format le plus partagé sous 10 000 abonnés (Socialinsider 2026).';
    }
    return 'Photo : le format de base de la page ; reprenez un sujet qui a déjà marché.';
  };

  const creneaux: Creneau[] = places.map((p) => {
    const format = formatDe.get(p) as FormatProgramme;
    const jour = ajouterJours(lundi, p.jourIndex);
    const inspiration = format === 'album' ? prendre(albumsForts, 'album')
      : format === 'photo' ? prendre(photosFortes, 'photo')
        : prendre(fortes, 'reel');
    const accroche = inspiration ? `« ${inspiration.accroche} »` : null;
    const sujet = format === 'collaboration'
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
    reperes.push(`Volume : ${total} publications cette semaine au lieu de ${actuel} ces 4 dernières semaines, au moins 2 heures d’écart entre deux (Buffer 2026 : la portée par publication baisse quand la fréquence monte).`);
  } else if (total > actuel) {
    reperes.push(`Volume : ${total} publications cette semaine au lieu de ${actuel}, sans semaine vide (Buffer 2026 : une semaine sans publication freine la croissance).`);
  } else {
    reperes.push(`Volume : ${total} publications, comme ces 4 dernières semaines.`);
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
    abonnesSemaine: e.gainMensuelRequis !== null ? Math.round((e.gainMensuelRequis * 7) / 30.4375) : null,
    creneaux,
    reperes,
    manques,
  };
}

export type Programme = ReturnType<typeof construireProgramme>;
