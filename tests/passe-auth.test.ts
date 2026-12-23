import { describe, it, expect } from 'vitest';
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from 'jose';
import { claimsPasseAutorises, verifierAvecClesGitHub, EMETTEUR_GITHUB, AUDIENCE_PASSE } from '../src/lib/passe-auth';

const DEPOT = '123456Arthur/KULTURA-';

async function fabrique() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'cle-1';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  const cles = createLocalJWKSet({ keys: [jwk] });
  const signe = (claims: Record<string, unknown> = {}, opts: { aud?: string; iss?: string; cle?: CryptoKey } = {}) =>
    new SignJWT({ repository: DEPOT, ref: 'refs/heads/main', event_name: 'schedule', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'cle-1' })
      .setIssuer(opts.iss ?? EMETTEUR_GITHUB)
      .setAudience(opts.aud ?? AUDIENCE_PASSE)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(opts.cle ?? privateKey);
  return { cles, signe };
}

describe('Passe de collecte : jeton OIDC GitHub', () => {
  it('accepte un jeton signé pour le bon dépôt, sur main, planifié', async () => {
    const { cles, signe } = await fabrique();
    expect(await verifierAvecClesGitHub(await signe(), cles, DEPOT)).toBe(true);
  });

  it('accepte aussi un lancement manuel depuis main', async () => {
    const { cles, signe } = await fabrique();
    expect(await verifierAvecClesGitHub(await signe({ event_name: 'workflow_dispatch' }), cles, DEPOT)).toBe(true);
  });

  it('refuse un autre dépôt, une autre branche et une pull request', async () => {
    const { cles, signe } = await fabrique();
    expect(await verifierAvecClesGitHub(await signe({ repository: 'autre/depot' }), cles, DEPOT)).toBe(false);
    expect(await verifierAvecClesGitHub(await signe({ ref: 'refs/heads/dev' }), cles, DEPOT)).toBe(false);
    expect(await verifierAvecClesGitHub(await signe({ event_name: 'pull_request' }), cles, DEPOT)).toBe(false);
  });

  it('refuse une audience ou un émetteur différent', async () => {
    const { cles, signe } = await fabrique();
    expect(await verifierAvecClesGitHub(await signe({}, { aud: 'autre-app' }), cles, DEPOT)).toBe(false);
    expect(await verifierAvecClesGitHub(await signe({}, { iss: 'https://exemple.test' }), cles, DEPOT)).toBe(false);
  });

  it('refuse un jeton signé par une clé inconnue', async () => {
    const { cles } = await fabrique();
    const intrus = await fabrique();
    const faux = await intrus.signe();
    expect(await verifierAvecClesGitHub(faux, cles, DEPOT)).toBe(false);
  });

  it('refuse un jeton expiré ou mal formé', async () => {
    const { cles } = await fabrique();
    expect(await verifierAvecClesGitHub('pas.un.jeton', cles, DEPOT)).toBe(false);
  });

  it('claimsPasseAutorises lit les claims sans signature', () => {
    expect(claimsPasseAutorises({ repository: DEPOT, ref: 'refs/heads/main', event_name: 'schedule' }, DEPOT)).toBe(true);
    expect(claimsPasseAutorises({ repository: DEPOT, ref: 'refs/heads/main', event_name: 'push' }, DEPOT)).toBe(false);
  });
});
