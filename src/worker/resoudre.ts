// Résolution des identifiants Facebook manquants (pages connues seulement par leur nom d'utilisateur).
// Appelée automatiquement par la passe de collecte : dès qu'un token est enregistré, l'identifiant est trouvé.
// Lancement manuel possible : npx tsx src/worker/resoudre.ts
import { fileURLToPath } from 'node:url';
import { db, fermer } from '../lib/db';
import { dechiffrer } from '../lib/secrets';
import { lireIdentifiantDuJeton, nomUtilisateurDepuisUrl, resoudrePageId } from './meta';

/** Normalise un nom pour comparer : sans accents, sans ponctuation ni espaces, en minuscules. */
export function normaliserNom(nom: string): string {
  return nom.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Vrai si le nom renvoyé par Meta correspond à la page. Meta peut ajouter un mot (« Academy », par exemple) :
 * on vérifie donc que le nom enregistré figure dans le nom de Meta.
 */
export function nomsCorrespondent(nomPage: string, nomMeta: string): boolean {
  const attendu = normaliserNom(nomPage);
  const recu = normaliserNom(nomMeta);
  return attendu.length > 0 && recu.includes(attendu);
}

/**
 * Vérifie que chaque identifiant enregistré correspond à la page de son jeton.
 * Un jeton de page renvoie sa propre page : si l'identifiant est faux, il est remplacé par celui de Meta,
 * seulement si le nom renvoyé correspond à la page. Sinon, rien n'est modifié et le jeton est signalé.
 */
export async function corrigerIdentifiantsDepuisJetons(): Promise<string[]> {
  const { rows } = await db().query<{
    id: string;
    code: string;
    nom: string;
    facebook_page_id: string | null;
    token_chiffre: Buffer;
  }>(`SELECT id, code, nom, facebook_page_id, token_chiffre FROM pages WHERE token_chiffre IS NOT NULL`);
  const comptes: string[] = [];
  for (const page of rows) {
    try {
      const lu = await lireIdentifiantDuJeton(dechiffrer(page.token_chiffre));
      if (!lu) {
        comptes.push(`${page.code} : Meta n'a pas renvoyé d'identifiant pour ce jeton.`);
        continue;
      }
      if (!nomsCorrespondent(page.nom, lu.name)) {
        comptes.push(`${page.code} : ce jeton appartient à une autre page. Identifiant inchangé.`);
        continue;
      }
      if (lu.id !== page.facebook_page_id) {
        await db().query(`UPDATE pages SET facebook_page_id = $2 WHERE id = $1`, [page.id, lu.id]);
        comptes.push(`${page.code} : identifiant corrigé.`);
      }
    } catch (err) {
      comptes.push(`${page.code} : vérification impossible (${err instanceof Error ? err.name : 'erreur'}).`);
    }
  }
  return comptes;
}

/** Renvoie un compte rendu par page. Une erreur sur une page n'interrompt pas les autres. */
export async function resoudreIdentifiantsManquants(): Promise<string[]> {
  const { rows } = await db().query<{ id: string; code: string; url: string; token_chiffre: Buffer | null }>(
    `SELECT id, code, url, token_chiffre FROM pages
      WHERE facebook_page_id IS NULL AND url IS NOT NULL AND lower(code) <> 'btc'`,
  );
  const comptes: string[] = [];
  for (const page of rows) {
    const nom = nomUtilisateurDepuisUrl(page.url);
    if (!nom) {
      comptes.push(`${page.code} : URL sans nom d'utilisateur, ignorée.`);
      continue;
    }
    if (!page.token_chiffre) continue; // pas de token : rien à faire pour l'instant
    try {
      const id = await resoudrePageId(nom, dechiffrer(page.token_chiffre));
      if (id) {
        await db().query(`UPDATE pages SET facebook_page_id = $2 WHERE id = $1`, [page.id, id]);
        comptes.push(`${page.code} : identifiant résolu.`);
      } else {
        comptes.push(`${page.code} : identifiant introuvable via l'API.`);
      }
    } catch (err) {
      comptes.push(`${page.code} : résolution impossible (${err instanceof Error ? err.name : 'erreur'}).`);
    }
  }
  return comptes;
}

// Exécution directe en ligne de commande.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  resoudreIdentifiantsManquants()
    .then(async (comptes) => {
      for (const ligne of comptes) console.log(ligne);
      await fermer();
    })
    .catch(async (err) => {
      console.error(String(err));
      await fermer();
      process.exit(1);
    });
}
