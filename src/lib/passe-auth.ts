// Authentification des appels planifiés (GitHub Actions) sans secret à copier.
// GitHub signe un jeton OIDC pour chaque exécution de workflow. L'application vérifie la signature,
// l'émetteur, l'audience, puis les claims : seul le dépôt autorisé, sur main, par planification ou
// par lancement manuel, est accepté.
import { jwtVerify, createRemoteJWKSet, type JWTPayload, type JWTVerifyGetKey } from 'jose';

export const EMETTEUR_GITHUB = 'https://token.actions.githubusercontent.com';
export const AUDIENCE_PASSE = 'pilotage-reseaux';
export const DEPOT_AUTORISE = process.env.DEPOT_COLLECTE ?? '123456Arthur/KULTURA-';

/** Vérifie les claims métier. La signature est vérifiée avant, par verifierAvecClesGitHub. */
export function claimsPasseAutorises(claims: JWTPayload, depot: string = DEPOT_AUTORISE): boolean {
  return claims.repository === depot
    && claims.ref === 'refs/heads/main'
    && (claims.event_name === 'schedule' || claims.event_name === 'workflow_dispatch');
}

export async function verifierAvecClesGitHub(jeton: string, cles: JWTVerifyGetKey, depot: string = DEPOT_AUTORISE): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(jeton, cles, { issuer: EMETTEUR_GITHUB, audience: AUDIENCE_PASSE });
    return claimsPasseAutorises(payload, depot);
  } catch {
    return false;
  }
}

let clesGitHub: JWTVerifyGetKey | null = null;

/** Clés publiques de GitHub, mises en cache par la bibliothèque. */
export async function verifierJetonGitHub(jeton: string): Promise<boolean> {
  clesGitHub ??= createRemoteJWKSet(new URL(`${EMETTEUR_GITHUB}/.well-known/jwks`));
  return verifierAvecClesGitHub(jeton, clesGitHub);
}
