// Cache et file d'attente des exports lourds (classeur Excel).
// L'hébergement gratuit n'a que 512 Mo de mémoire : un seul calcul tourne à la fois, les demandes identiques
// partagent le même calcul (un double clic ne lance pas deux calculs), et le résultat reste disponible
// quelques minutes pour les téléchargements suivants.

export type CacheExport<T> = {
  /** Renvoie le résultat gardé, ou lance le calcul (en file d'attente) s'il n'existe pas. */
  obtenir(cle: string, fabriquer: () => Promise<T>): Promise<T>;
  /** Oublie tous les résultats gardés (après une collecte, les données ont changé). */
  vider(): void;
  nombreMemorises(): number;
};

export function creerCacheExport<T>(dureeMs: number, maintenant: () => number = Date.now): CacheExport<T> {
  const memoire = new Map<string, { jusqua: number; valeur: T }>();
  const enCours = new Map<string, Promise<T>>();
  // Chaque calcul attend la fin du précédent : un seul export en mémoire à la fois.
  let file: Promise<unknown> = Promise.resolve();

  function oublierLesExpires(): void {
    const t = maintenant();
    for (const [cle, entree] of memoire) {
      if (entree.jusqua <= t) memoire.delete(cle);
    }
  }

  return {
    obtenir(cle, fabriquer) {
      const memorise = memoire.get(cle);
      if (memorise && memorise.jusqua > maintenant()) return Promise.resolve(memorise.valeur);
      const deja = enCours.get(cle);
      if (deja) return deja;

      const calcul = file.then(async () => {
        const valeur = await fabriquer();
        oublierLesExpires();
        memoire.set(cle, { jusqua: maintenant() + dureeMs, valeur });
        return valeur;
      });
      file = calcul.catch(() => undefined);
      enCours.set(cle, calcul);
      return calcul.finally(() => enCours.delete(cle));
    },
    vider() {
      memoire.clear();
    },
    nombreMemorises() {
      return memoire.size;
    },
  };
}
