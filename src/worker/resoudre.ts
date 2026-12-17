// Résolution des identifiants Facebook manquants (pages connues seulement par leur nom d'utilisateur).
// Appelée automatiquement par la passe de collecte : dès qu'un token est enregistré, l'identifiant est trouvé.
// Lancement manuel possible : npx tsx src/worker/resoudre.ts
import { fileURLToPath } from 'node:url';
import { db, fermer } from '../lib/db';
import { dechiffrer } from '../lib/secrets';
import { nomUtilisateurDepuisUrl, resoudrePageId } from './meta';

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
