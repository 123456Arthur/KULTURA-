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

/** Réponses qui ne relancent pas la vérification de session (évite les boucles). */
const CHEMINS_SANS_VERIFICATION = ['/auth/login', '/me'];

export async function api<T>(chemin: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${chemin}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const corps = (await res.json().catch(() => ({}))) as { erreur?: string; code?: string };
    const sessionAVerifier = res.status === 401 || corps.code === 'CHANGEMENT_REQUIS';
    if (sessionAVerifier && !CHEMINS_SANS_VERIFICATION.includes(chemin)) {
      window.dispatchEvent(new Event(EVENEMENT_SESSION));
    }
    throw new Error(corps.erreur ?? `Erreur ${res.status}`);
  }
  return res.json() as Promise<T>;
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
  return `${v.toFixed(decimales)} %`;
}

export function tauxEng(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return INDISPONIBLE;
  return `${(Number(v) * 100).toFixed(2)} %`;
}

export const STATUT_LIBELLE: Record<string, string> = {
  en_avance: 'En avance',
  dans_les_temps: 'Dans les temps',
  en_retard: 'En retard',
  a_completer: A_COMPLETER,
};
