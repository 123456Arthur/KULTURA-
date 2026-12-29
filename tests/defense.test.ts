import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../src/api/server';
import Fastify from 'fastify';
import { enregistrerDefense, estPiege, LimiteDebit } from '../src/api/defense';

afterAll(async () => {
  await app.close();
});

describe('pièges et limite de débit', () => {
  it('reconnaît les chemins de copie sans toucher aux pages de l’application', () => {
    for (const chemin of ['/.env', '/.git/config', '/backup.zip', '/src/api/server.ts', '/wp-admin', '/package.json', '/api/debug', '/%2e%65nv']) {
      expect(estPiege(chemin), chemin).toBe(true);
    }
    for (const chemin of ['/', '/pages', '/publications', '/classement', '/reglages', '/.well-known/security.txt', '/api/sante', '/api/pages/natiora-kely/dashboard', '/logo-pilotage.png', '/robots.txt']) {
      expect(estPiege(chemin), chemin).toBe(false);
    }
  });

  it('limite le débit par adresse et le rétablit après la fenêtre', () => {
    const limite = new LimiteDebit(3, 60_000);
    const t0 = 1_000_000;
    expect([limite.autoriser('a', t0), limite.autoriser('a', t0 + 1), limite.autoriser('a', t0 + 2), limite.autoriser('a', t0 + 3)]).toEqual([true, true, true, false]);
    expect(limite.autoriser('b', t0 + 3)).toBe(true);
    expect(limite.autoriser('a', t0 + 60_001)).toBe(true);
  });

  it('répond « Introuvable » à un piège, sans page du site, avec la consigne de non-indexation', async () => {
    process.env.DELAI_PIEGE_MS = '0';
    const reponse = await app.inject({ method: 'GET', url: '/.git/config' });
    expect(reponse.statusCode).toBe(404);
    expect(reponse.json()).toEqual({ erreur: 'Introuvable' });
    expect(reponse.headers['x-robots-tag']).toContain('noindex');
  });

  it('limite les envois vers les photos, sans gêner leur lecture', async () => {
    const essai = Fastify();
    enregistrerDefense(essai);
    essai.get('/api/medias/:id', async () => 'lecture');
    essai.post('/api/medias/:id', async () => 'envoi');
    for (let i = 0; i < 600; i++) await essai.inject({ method: 'POST', url: '/api/medias/a' });
    expect((await essai.inject({ method: 'POST', url: '/api/medias/a' })).statusCode).toBe(429);
    for (let i = 0; i < 700; i++) {
      expect((await essai.inject({ method: 'GET', url: '/api/medias/a' })).statusCode).toBe(200);
    }
    await essai.close();
  });
});
