// Choix de la base de données utilisée par l'application.
//  - Tant que NOUVELLE_BASE_URL n'est pas renseignée : la base d'origine (DATABASE_URL, sur Render).
//  - Dès que NOUVELLE_BASE_URL est renseignée : la nouvelle base (Neon). Elle est remplie une seule fois,
//    à partir de l'origine, au démarrage suivant (voir copie-base.ts). Ensuite, l'origine n'est plus lue.
// Cette variable ne doit jamais être supprimée : sans elle, l'application reviendrait à l'ancienne base.
import type pg from 'pg';

export type Base = {
  url: string;
  /** TLS avec vérification du certificat (obligatoire pour la nouvelle base). */
  tls: boolean;
  cible: 'origine' | 'nouvelle';
};

export function baseActive(env: NodeJS.ProcessEnv = process.env): Base {
  const nouvelle = env.NOUVELLE_BASE_URL?.trim();
  if (nouvelle) return { url: nouvelle, tls: true, cible: 'nouvelle' };
  return baseOrigine(env);
}

/** L'ancienne base (Render) : c'est la source de la copie, et la base active tant que la bascule n'est pas faite. */
export function baseOrigine(env: NodeJS.ProcessEnv = process.env): Base {
  const url = env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL est requis.');
  return { url, tls: env.DATABASE_SSL === 'true', cible: 'origine' };
}

/**
 * Options de connexion pg. Avec TLS, les paramètres sslmode et channel_binding de l'URL sont retirés
 * et le certificat du serveur est vérifié : la sécurité ne dépend pas d'un paramètre de texte.
 */
export function optionsConnexion(base: Base): pg.ClientConfig {
  if (!base.tls) return { connectionString: base.url };
  const url = new URL(base.url);
  url.searchParams.delete('sslmode');
  url.searchParams.delete('channel_binding');
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: true } };
}
