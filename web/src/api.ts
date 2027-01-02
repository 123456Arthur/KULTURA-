// Client API. Le navigateur envoie le cookie de session ; aucun token n'est manipulé ici.
export const TZ = 'Indian/Antananarivo';
export const INDISPONIBLE = 'Donnée indisponible';
export const A_COMPLETER = 'À compléter';

/** Profil de la personne connectée, tel que renvoyé par /api/me et /api/auth/login. */
export type SessionUtilisateur = {
  role: 'administrateur' | 'editeur' | 'lecteur';
  nom: string;
  email: string;
  doitChangerMotDePasse: boolean;
  /** Le propriétaire du site est le seul à ajouter, modifier ou réinitialiser des comptes. */
  proprietaire: boolean;
};

/** Événement émis quand la session doit être vérifiée de nouveau : expirée, révoquée ou changement requis. */
export const EVENEMENT_SESSION = 'session-a-verifier';

/** Événement émis quand une adresse, un mot de passe ou un compte change : le journal de sécurité se relit. */
export const EVENEMENT_JOURNAL = 'journal-a-recharger';

/** Réponses qui ne relancent pas la vérification de session (évite les boucles). */
const CHEMINS_SANS_VERIFICATION = ['/auth/login', '/me'];

/** Message affiché quand le serveur ne répond pas : hébergement gratuit en veille, ou connexion coupée. */
export const MESSAGE_SERVEUR_EN_VEILLE =
  'Le serveur ne répond pas encore. Il se réveille (hébergement gratuit, environ une minute), ou ta connexion est coupée.';

/** Le serveur n'a pas répondu (veille, redémarrage, connexion coupée). Rien n'a été traité côté serveur. */
export class ErreurServeurEnVeille extends Error {
  constructor() {
    super(MESSAGE_SERVEUR_EN_VEILLE);
    this.name = 'ErreurServeurEnVeille';
  }
}

/** Les lectures (GET) sont relancées toutes seules quand le serveur se réveille. Les écritures jamais. */
const ESSAIS_LECTURE = 3;
const DELAI_ENTRE_LECTURES_MS = 5000;
const STATUTS_EN_VEILLE = [502, 503, 504];

export async function api<T>(chemin: string, options: RequestInit = {}): Promise<T> {
  const lecture = (options.method ?? 'GET').toUpperCase() === 'GET';
  for (let essai = 1; ; essai += 1) {
    try {
      return await envoyer<T>(chemin, options);
    } catch (err) {
      if (!(err instanceof ErreurServeurEnVeille) || !lecture || essai >= ESSAIS_LECTURE) throw err;
      await new Promise((resoudre) => setTimeout(resoudre, DELAI_ENTRE_LECTURES_MS));
    }
  }
}

async function envoyer<T>(chemin: string, options: RequestInit): Promise<T> {
  let res: Response;
  // Le type JSON n'est annoncé qu'avec un corps. Un POST sans corps (ex. envoi de test) annoncé en JSON
  // est refusé par le serveur comme « Requête invalide ».
  const entetes: Record<string, string> = options.body !== undefined ? { 'Content-Type': 'application/json' } : {};
  try {
    res = await fetch(`/api${chemin}`, {
      credentials: 'include',
      headers: entetes,
      ...options,
    });
  } catch {
    throw new ErreurServeurEnVeille();
  }
  if (!res.ok) {
    if (STATUTS_EN_VEILLE.includes(res.status)) throw new ErreurServeurEnVeille();
    const corps = (await res.json().catch(() => ({}))) as { erreur?: string; code?: string };
    const sessionAVerifier = res.status === 401 || corps.code === 'CHANGEMENT_REQUIS';
    if (sessionAVerifier && !CHEMINS_SANS_VERIFICATION.includes(chemin)) {
      window.dispatchEvent(new Event(EVENEMENT_SESSION));
    }
    throw new Error(corps.erreur ?? `Erreur ${res.status}`);
  }
  return res.json() as Promise<T>;
}

/**
 * Télécharge un fichier protégé par la session (Excel, CSV). Les erreurs sont expliquées en français,
 * jamais affichées comme une page brute du serveur.
 */
export async function telechargerFichier(chemin: string, nomParDefaut: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api${chemin}`, { credentials: 'include' });
  } catch {
    throw new Error('Connexion impossible : vérifie ta connexion internet, puis réessaie.');
  }
  if (!res.ok) {
    if (res.status === 401) {
      window.dispatchEvent(new Event(EVENEMENT_SESSION));
      throw new Error('Ta session a expiré : reconnecte-toi, puis réessaie.');
    }
    if (res.status >= 500) {
      // Le serveur peut expliquer (par exemple un classeur trop lourd) : son message passe avant le message général.
      const corps = (await res.json().catch(() => ({}))) as { erreur?: string };
      throw new Error(corps.erreur ?? 'Le serveur est occupé ou se réveille (hébergement gratuit). Réessaie dans une minute.');
    }
    const corps = (await res.json().catch(() => ({}))) as { erreur?: string };
    throw new Error(corps.erreur ?? `Le téléchargement a échoué (erreur ${res.status}).`);
  }
  const nom = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? nomParDefaut;
  const url = URL.createObjectURL(await res.blob());
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nom;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Formate une date UTC dans le fuseau d'affichage. */
export function dateLocale(iso: string | null | undefined): string {
  if (!iso) return A_COMPLETER;
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

export function nombre(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return INDISPONIBLE;
  return new Intl.NumberFormat('fr-FR').format(Number(v));
}

export function pourcentage(v: number | null | undefined, decimales = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return INDISPONIBLE;
  // À la française : 34,7 % (virgule décimale).
  return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales }).format(v)} %`;
}

/** Taux d’engagement en pourcentage, à la française : 0,74 %. */
export function tauxEng(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return INDISPONIBLE;
  const texte = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) * 100);
  return `${texte} %`;
}

export const STATUT_LIBELLE: Record<string, string> = {
  atteint: 'Objectif atteint',
  en_avance: 'En avance',
  dans_le_rythme: 'Dans le rythme',
  dans_les_temps: 'Dans le rythme',
  a_accelerer: 'À accélérer',
  en_retard: 'En retard',
  a_completer: A_COMPLETER,
};
