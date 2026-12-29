// Historique des abonnés : lecture jour par jour de la métrique page_fans, sans jamais inventer de valeur.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { lireAbonnesParJour } from '../src/worker/meta';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('lireAbonnesParJour', () => {
  it('lit le nombre d’abonnés jour par jour et ignore les valeurs illisibles', async () => {
    const appels: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        appels.push(String(url));
        return new Response(
          JSON.stringify({
            data: [
              {
                name: 'page_fans',
                values: [
                  { value: 2100, end_time: '2026-11-02T08:00:00+0000' },
                  { value: 2105, end_time: '2026-11-03T08:00:00+0000' },
                  { value: 'x', end_time: '2026-11-04T08:00:00+0000' },
                  { value: 2110, end_time: 'date-illisible' },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );

    const releves = await lireAbonnesParJour(
      '123',
      'jeton-de-test',
      new Date('2026-11-01T00:00:00Z'),
      new Date('2026-12-29T12:00:00Z'),
    );

    expect(releves).toEqual([
      { date: new Date('2026-11-02T08:00:00Z'), valeur: 2100 },
      { date: new Date('2026-11-03T08:00:00Z'), valeur: 2105 },
    ]);
    expect(appels[0]).toContain('/123/insights');
    expect(appels[0]).toContain('metric=page_follows');
    expect(appels[0]).toContain('period=day');
    expect(appels[0]).toContain('since=2026-11-01');
  });

  it('renvoie une liste vide quand Meta ne fournit aucune valeur', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } })),
    );
    const releves = await lireAbonnesParJour('123', 'jeton-de-test', new Date('2026-11-01T00:00:00Z'), new Date('2026-12-29T12:00:00Z'));
    expect(releves).toEqual([]);
  });
});
