import { describe, it, expect, vi, afterEach } from 'vitest';
import { listerPublicationsDepuis } from '../src/worker/meta';

afterEach(() => vi.unstubAllGlobals());

describe('Rattrapage : pagination Facebook', () => {
  it('suit les pages et s’arrête dès qu’une publication est antérieure à la date', async () => {
    const pages = [
      { data: [
        { id: 'a', created_time: '2026-12-10T10:00:00+0000' },
        { id: 'b', created_time: '2026-11-05T10:00:00+0000' },
      ], paging: { cursors: { after: 'c1' }, next: 'https://graph.facebook.com/suite' } },
      { data: [
        { id: 'c', created_time: '2026-11-02T10:00:00+0000' },
        { id: 'd', created_time: '2026-10-30T10:00:00+0000' },
      ], paging: { cursors: { after: 'c2' }, next: 'https://graph.facebook.com/suite' } },
      { data: [{ id: 'e', created_time: '2026-10-01T10:00:00+0000' }], paging: {} },
    ];
    const appels: (string | null)[] = [];
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const apres = new URL(String(url)).searchParams.get('after');
      appels.push(apres);
      const index = apres === null ? 0 : apres === 'c1' ? 1 : 2;
      return new Response(JSON.stringify(pages[index]), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    const resultat = await listerPublicationsDepuis('123', 'jeton-factice', new Date('2026-11-01T00:00:00+03:00'));

    expect(resultat.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(appels).toEqual([null, 'c1']);
  });

  it('ne demande pas de page suivante quand Facebook n’en annonce aucune', async () => {
    let appels = 0;
    vi.stubGlobal('fetch', async () => {
      appels++;
      return new Response(JSON.stringify({ data: [{ id: 'x', created_time: '2026-12-01T08:00:00+0000' }], paging: {} }), { status: 200 });
    });
    const resultat = await listerPublicationsDepuis('123', 'jeton-factice', new Date('2026-11-01T00:00:00+03:00'));
    expect(resultat).toHaveLength(1);
    expect(appels).toBe(1);
  });

  it('normalise les dates au format +0000 de Facebook', async () => {
    vi.stubGlobal('fetch', async () =>
      new Response(JSON.stringify({ data: [{ id: 'y', created_time: '2026-12-01T08:30:00+0000' }], paging: {} }), { status: 200 }));
    const [p] = await listerPublicationsDepuis('123', 'jeton-factice', new Date('2026-11-01T00:00:00+03:00'));
    expect(p!.createdTime).toBe('2026-12-01T08:30:00.000Z');
  });
});
