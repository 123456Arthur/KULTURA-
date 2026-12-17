// Règles de capture : délai de 36 heures et backoff de réessai.
export const DELAI_CAPTURE_MS = 36 * 60 * 60 * 1000; // 1 jour + 12 heures

// Backoff progressif : 15 min, 1 h, 6 h, puis 24 h maximum.
export const BACKOFF_MS = [
  15 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000,
] as const;

/** Date de capture = published_at + 36 h. Retourne un Date UTC. */
export function calculerCaptureDue(publishedAt: Date): Date {
  return new Date(publishedAt.getTime() + DELAI_CAPTURE_MS);
}

/** Vrai si la capture peut être exécutée maintenant (garde-fou avant tout appel API). */
export function captureEstDue(captureDue: Date, maintenant: Date = new Date()): boolean {
  return maintenant.getTime() >= captureDue.getTime();
}

/** Délai avant la prochaine tentative, selon le nombre de tentatives déjà échouées (1-based). */
export function delaiRetry(tentativesEchouees: number): number | null {
  if (tentativesEchouees < 1) return null;
  const index = tentativesEchouees - 1;
  return index < BACKOFF_MS.length ? (BACKOFF_MS[index] ?? null) : null;
}

/** Clé d'idempotence unique : une seule capture J+36h par publication. */
export function cleIdempotenceCapture(postUuid: string): string {
  return `capture:${postUuid}:J+36h`;
}

/** Une capture est "en retard" si elle s'exécute après l'échéance (outage du worker). */
export function captureEstEnRetard(captureDue: Date, executeeA: Date = new Date()): boolean {
  return executeeA.getTime() > captureDue.getTime();
}
