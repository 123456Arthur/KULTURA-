// Veille concurrentielle : règles de saisie et taux d’engagement d’une publication concurrente.
// Meta ne donne pas accès aux publications des autres pages : tout ce qui est suivi ici est saisi ou vérifié à la main.
// Une donnée absente reste absente (« À compléter »), jamais remplacée par 0.
export const FORMATS_VEILLE = ['photo', 'vidéo', 'carrousel', 'lien', 'texte'] as const;

export type Resultat<T> = { ok: true; valeur: T } | { ok: false; erreur: string };

export interface ConcurrentSaisi {
  nom: string;
  url: string | null;
  domaine: string;
  followers: number | null;
  notes: string | null;
}

export interface PublicationConcurrenteSaisie {
  url: string | null;
  publieLe: Date;
  format: string | null;
  accroche: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  abonnesAuMoment: number | null;
  notes: string | null;
}

const URL_VALIDE = /^https?:\/\/\S{4,500}$/i;
const MAX_NOTES = 2000;
const MAX_ENTIER = 1_000_000_000;

function texte(v: unknown, nom: string, min: number, max: number, optionnel: boolean): Resultat<string | null> {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    return optionnel ? { ok: true, valeur: null } : { ok: false, erreur: `${nom} : champ obligatoire.` };
  }
  if (typeof v !== 'string') return { ok: false, erreur: `${nom} : texte attendu.` };
  const propre = v.trim();
  if (propre.length < min) return { ok: false, erreur: `${nom} : au moins ${min} caractères.` };
  if (propre.length > max) return { ok: false, erreur: `${nom} : ${max} caractères maximum.` };
  return { ok: true, valeur: propre };
}

function entier(v: unknown, nom: string): Resultat<number | null> {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return { ok: true, valeur: null };
  const n = typeof v === 'string' ? Number(v.trim()) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_ENTIER) {
    return { ok: false, erreur: `${nom} : nombre entier positif attendu.` };
  }
  return { ok: true, valeur: n };
}

function lien(v: unknown): Resultat<string | null> {
  const r = texte(v, 'Lien', 4, 500, true);
  if (!r.ok || r.valeur === null) return r;
  if (!URL_VALIDE.test(r.valeur)) return { ok: false, erreur: 'Lien : adresse http ou https attendue.' };
  return r;
}

/** Valide un concurrent. Le domaine doit exister parmi les domaines des pages : pas de groupe créé par une faute de frappe. */
export function validerConcurrent(b: Record<string, unknown>, domainesConnus: readonly string[]): Resultat<ConcurrentSaisi> {
  const nom = texte(b.nom, 'Nom', 2, 120, false);
  if (!nom.ok) return nom;
  const domaine = texte(b.domaine, 'Domaine', 2, 80, false);
  if (!domaine.ok) return domaine;
  if (!domainesConnus.includes(domaine.valeur as string)) {
    return { ok: false, erreur: `Domaine inconnu. Choisissez parmi : ${domainesConnus.join(', ')}.` };
  }
  const url = lien(b.url);
  if (!url.ok) return url;
  const followers = entier(b.followers, 'Abonnés');
  if (!followers.ok) return followers;
  const notes = texte(b.notes, 'Notes', 0, MAX_NOTES, true);
  if (!notes.ok) return notes;
  return {
    ok: true,
    valeur: { nom: nom.valeur as string, url: url.valeur, domaine: domaine.valeur as string, followers: followers.valeur, notes: notes.valeur },
  };
}

/** Valide une publication concurrente. La date est obligatoire : sans elle, l’heure et le jour ne peuvent pas être analysés. */
export function validerPublicationConcurrente(b: Record<string, unknown>): Resultat<PublicationConcurrenteSaisie> {
  const url = lien(b.url);
  if (!url.ok) return url;
  const dateTexte = typeof b.publie_le === 'string' ? b.publie_le.trim() : '';
  // Sans fuseau, le serveur lirait l’heure dans son propre fuseau (UTC sur Render) : le fuseau est obligatoire.
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(dateTexte) || Number.isNaN(new Date(dateTexte).getTime())) {
    return { ok: false, erreur: 'Date de publication : date, heure et fuseau attendus (ex. 2026-12-28T19:30+03:00).' };
  }
  const format = texte(b.format, 'Format', 1, 20, true);
  if (!format.ok) return format;
  if (format.valeur !== null && !(FORMATS_VEILLE as readonly string[]).includes(format.valeur)) {
    return { ok: false, erreur: `Format : ${FORMATS_VEILLE.join(', ')}.` };
  }
  const accroche = texte(b.accroche, 'Accroche ou légende', 0, MAX_NOTES, true);
  if (!accroche.ok) return accroche;
  const likes = entier(b.likes, 'Réactions');
  if (!likes.ok) return likes;
  const comments = entier(b.comments, 'Commentaires');
  if (!comments.ok) return comments;
  const shares = entier(b.shares, 'Partages');
  if (!shares.ok) return shares;
  const abonnes = entier(b.abonnes_au_moment, 'Abonnés au moment de la publication');
  if (!abonnes.ok) return abonnes;
  const notes = texte(b.notes, 'Notes', 0, MAX_NOTES, true);
  if (!notes.ok) return notes;
  return {
    ok: true,
    valeur: {
      url: url.valeur,
      publieLe: new Date(dateTexte),
      format: format.valeur,
      accroche: accroche.valeur,
      likes: likes.valeur,
      comments: comments.valeur,
      shares: shares.valeur,
      abonnesAuMoment: abonnes.valeur,
      notes: notes.valeur,
    },
  };
}

/** Taux d’engagement d’un concurrent : (réactions + commentaires + partages) / abonnés. Null si une donnée manque. */
export function tauxConcurrent(p: { likes: number | null; comments: number | null; shares: number | null; abonnes: number | null }): number | null {
  if (p.likes === null || p.comments === null || p.shares === null || p.abonnes === null || p.abonnes <= 0) return null;
  return (p.likes + p.comments + p.shares) / p.abonnes;
}
