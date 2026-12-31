import { describe, expect, it } from 'vitest';
import { doitLimiter } from '../src/api/defense';

describe('limite de débit : quelles requêtes comptent', () => {
  it('compte toutes les écritures', () => {
    expect(doitLimiter('POST', '/api/auth/login')).toBe(true);
    expect(doitLimiter('PUT', '/api/competitors/3')).toBe(true);
    expect(doitLimiter('DELETE', '/api/posts/9')).toBe(true);
  });

  it("compte les lectures de l'API, avec ou sans paramètres", () => {
    expect(doitLimiter('GET', '/api/pages')).toBe(true);
    expect(doitLimiter('GET', '/api/posts?jours=30')).toBe(true);
    expect(doitLimiter('HEAD', '/api/sante')).toBe(true);
  });

  it('ne compte pas les fichiers du site ni les photos', () => {
    expect(doitLimiter('GET', '/')).toBe(false);
    expect(doitLimiter('GET', '/assets/index-abc123.js')).toBe(false);
    expect(doitLimiter('GET', '/api/medias/42')).toBe(false);
    expect(doitLimiter('HEAD', '/api/medias/42?v=2')).toBe(false);
  });

  it('compte toujours les pièges, même en lecture hors API', () => {
    expect(doitLimiter('GET', '/.env')).toBe(true);
    expect(doitLimiter('GET', '/.git/config')).toBe(true);
    expect(doitLimiter('GET', '/src/index.ts')).toBe(true);
  });
});
