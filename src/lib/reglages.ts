// Réglages d'une page saisis par l'administrateur depuis le site. Fonction pure, testée.
export const STATUTS_PAGE = ['actif', 'en_attente_acces'] as const;

export interface ReglagesSaisis {
  token?: unknown;
  statut?: unknown;
  followers_cibles?: unknown;
}

/** Liste des erreurs de saisie. Une liste vide signifie que la saisie est acceptable. */
export function validerReglages(saisie: ReglagesSaisis): string[] {
  const erreurs: string[] = [];

  if (saisie.token !== undefined && typeof saisie.token !== 'string') {
    erreurs.push('Token invalide');
  } else if (typeof saisie.token === 'string' && saisie.token.trim() !== '') {
    const token = saisie.token.trim();
    if (token.length < 20 || token.length > 2000 || /\s/.test(token)) {
      erreurs.push('Token invalide : 20 caractères minimum, sans espace');
    }
  }

  if (saisie.statut !== undefined && !(STATUTS_PAGE as readonly unknown[]).includes(saisie.statut)) {
    erreurs.push('Statut invalide');
  }

  if (saisie.followers_cibles !== undefined) {
    const cible = Number(saisie.followers_cibles);
    if (!Number.isInteger(cible) || cible <= 0 || cible > 10_000_000) {
      erreurs.push('Objectif d’abonnés invalide');
    }
  }

  return erreurs;
}
