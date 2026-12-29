import { afterEach, describe, expect, it, vi } from 'vitest';
import { lireImagePublication } from '../src/worker/meta';

afterEach(() => {
  vi.unstubAllGlobals();
});

const reponseJson = (corps: unknown) =>
  new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });

describe('photos Facebook dont l’adresse a expiré', () => {
  it('demande à Meta une adresse neuve pour la photo d’une publication', async () => {
    const appels: string[] = [];
    vi.stubGlobal('fetch', async (url: string | URL) => {
      appels.push(String(url));
      return reponseJson({ full_picture: 'https://scontent.fbcdn.net/neuve.jpg' });
    });
    expect(await lireImagePublication('123_456', 'jeton-de-test')).toBe('https://scontent.fbcdn.net/neuve.jpg');
    expect(appels[0]).toContain('/123_456');
    expect(appels[0]).toContain('fields=full_picture');
  });

  it('renvoie null quand Meta ne fournit plus de photo (publication sans image)', async () => {
    vi.stubGlobal('fetch', async () => reponseJson({ id: '123_457' }));
    expect(await lireImagePublication('123_457', 'jeton-de-test')).toBeNull();
  });
});
