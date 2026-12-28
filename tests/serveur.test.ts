import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { app } from '../src/api/server';

beforeAll(() => {
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
  process.env.CRON_SECRET = 'c'.repeat(40);
});

describe('En-têtes de sécurité', () => {
  it('envoie la politique CSP et nosniff, sans ouverture CORS', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/sante' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('Routes API', () => {
  it('répond en JSON à une route API inconnue', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/inexistante' });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-type']).toContain('application/json');
  });

  it('exige une session pour les données', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/pages' });
    expect(r.statusCode).toBe(401);
  });

  it('exige une session pour l’analyse d’une publication', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/posts/00000000-0000-4000-8000-000000000000/analyse' });
    expect(r.statusCode).toBe(401);
  });
});

describe('Passe de collecte déclenchée par le planificateur', () => {
  it('refuse une requête sans secret', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/internal/passe' });
    expect(r.statusCode).toBe(401);
  });

  it('refuse un mauvais secret', async () => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/internal/passe',
      headers: { authorization: `Bearer ${'d'.repeat(40)}` },
    });
    expect(r.statusCode).toBe(401);
  });

  it('refuse l’accès si CRON_SECRET est trop court et si le jeton n’est pas un jeton GitHub valide', async () => {
    const avant = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'court';
    const r = await app.inject({
      method: 'POST',
      url: '/api/internal/passe',
      headers: { authorization: 'Bearer court' },
    });
    process.env.CRON_SECRET = avant;
    expect(r.statusCode).toBe(401);
  });
});

const siteConstruit = fileURLToPath(new URL('../web/dist/index.html', import.meta.url));
describe.skipIf(!existsSync(siteConstruit))('Site servi par l\'API (après npm --prefix web run build)', () => {
  it('renvoie index.html pour une route du site', async () => {
    const r = await app.inject({ method: 'GET', url: '/pages/tetik-asako' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
  });

  it('ne renvoie pas index.html pour un fichier manquant', async () => {
    const r = await app.inject({ method: 'GET', url: '/assets/inexistant.js' });
    expect(r.statusCode).toBe(404);
  });
});
