// La passe de collecte répond tout de suite (202) et tourne en arrière-plan ; une seule passe à la fois (409).
import { describe, it, expect, beforeAll, vi } from 'vitest';

const { passeDeCollecte } = vi.hoisted(() => ({ passeDeCollecte: vi.fn(async (): Promise<void> => undefined) }));
vi.mock('../src/worker/passe', () => ({ passeDeCollecte }));

import { app } from '../src/api/server';

const SECRET = 'c'.repeat(40);
const appel = () => app.inject({
  method: 'POST',
  url: '/api/internal/passe',
  headers: { authorization: `Bearer ${SECRET}` },
});

describe('Passe de collecte asynchrone', () => {
  beforeAll(() => {
    process.env.CRON_SECRET = SECRET;
  });

  it('répond 202 sans attendre la fin, refuse une seconde passe pendant la première, puis repart', async () => {
    let liberer: () => void = () => undefined;
    passeDeCollecte.mockImplementationOnce(() => new Promise<void>((resolve) => { liberer = resolve; }));

    const premiere = await appel();
    expect(premiere.statusCode).toBe(202);
    expect(premiere.json().accepte).toBe(true);

    const seconde = await appel();
    expect(seconde.statusCode).toBe(409);

    liberer();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const troisieme = await appel();
    expect(troisieme.statusCode).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('refuse un appel sans jeton valable, sans lancer de passe', async () => {
    const avant = passeDeCollecte.mock.calls.length;
    const refus = await app.inject({
      method: 'POST',
      url: '/api/internal/passe',
      headers: { authorization: `Bearer ${'d'.repeat(40)}` },
    });
    expect(refus.statusCode).toBe(401);
    expect(passeDeCollecte.mock.calls.length).toBe(avant);
  });
});
