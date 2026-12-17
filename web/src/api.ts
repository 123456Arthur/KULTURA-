// Client API. Le navigateur envoie le cookie de session ; aucun token n'est manipulé ici.
export const TZ = 'Indian/Antananarivo';
export const INDISPONIBLE = 'Donnée indisponible';
export const A_COMPLETER = 'À compléter';

export async function api<T>(chemin: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${chemin}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const corps = await res.json().catch(() => ({}));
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
