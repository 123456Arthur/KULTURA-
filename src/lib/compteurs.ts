// Compteurs d'une publication lue auprès de Meta. Fonction pure, testée sans appel réseau.

export interface CompteursLus {
  likes: number | null;
  comments: number | null;
  shares: number;
  /** Compteurs absents de la réponse. Les partages n'y figurent jamais : leur absence vaut 0. */
  indisponibles: string[];
}

/**
 * Compteurs d'une réponse Graph reçue avec succès.
 *
 * Partages : Meta omet le champ « shares » quand la publication n'a aucun partage, donc une lecture réussie
 * sans ce champ vaut 0. Constats sur les données : aucun partage à 0 n'a jamais été reçu ; les absences se
 * répartissent de la même façon entre photos, vidéos et carrousels ; la réponse brute ne contient pas la clé.
 * À confirmer dans Facebook : une publication sans partage n'y affiche aucun nombre de partages.
 *
 * J’aime et commentaires : un résumé absent reste null (« Donnée indisponible ») et n'est jamais compté à 0.
 */
export function compteursDepuisLecture(base: any): CompteursLus {
  const indisponibles: string[] = [];
  const likes = typeof base?.reactions?.summary?.total_count === 'number' ? base.reactions.summary.total_count : null;
  const comments = typeof base?.comments?.summary?.total_count === 'number' ? base.comments.summary.total_count : null;
  const shares = typeof base?.shares?.count === 'number' ? base.shares.count : 0;
  if (likes === null) indisponibles.push('likes');
  if (comments === null) indisponibles.push('comments');
  return { likes, comments, shares, indisponibles };
}
