// Identifiants des pages : chaque identifiant enregistré doit correspondre à la page de son jeton.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { lireIdentifiantDuJeton } from '../src/worker/meta';
import { nomsCorrespondent, normaliserNom } from '../src/worker/resoudre';

const reponse = (status: number, corps: unknown) =>
  new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Correspondance entre le nom enregistré et le nom renvoyé par Meta', () => {
  it('accepte les sept pages, malgré accents, apostrophes et casse', () => {
    const paires: Array<[string, string]> = [
      ['Leadership Training Institute', 'Leadership training Institute'],
      ['Tetik’asako', "Tetik'asako"],
      ['Tatitra', 'Tatitra'],
      ['Tsidika', 'Tsidika'],
      ['Natiora Kely', 'Natiora Kely'],
      ['Fanilon’ny Mpandraharaha', "Fanilon'ny mpandraharaha Academy"],
      ['Tanàna Art Gallery', 'Tanàna Art Gallery'],
    ];
    for (const [enregistre, meta] of paires) {
      expect(nomsCorrespondent(enregistre, meta)).toBe(true);
    }
  });

  it('refuse un jeton qui appartient à une autre page ou à un compte personnel', () => {
    expect(nomsCorrespondent('Tatitra', "Tetik'asako")).toBe(false);
    expect(nomsCorrespondent('Tetik’asako', 'Arthur Ulrich')).toBe(false);
    expect(nomsCorrespondent('Tatitra', '')).toBe(false);
  });

  it('normalise sans accents, ponctuation ni espaces', () => {
    expect(normaliserNom('Tanàna Art-Gallery !')).toBe('tananaartgallery');
  });
});

describe('Lecture de l’identifiant d’un jeton de page', () => {
  it('renvoie l’identifiant et le nom de la page du jeton', async () => {
    vi.stubGlobal('fetch', async (url: string | URL) => {
      expect(new URL(String(url)).pathname).toMatch(/\/me$/);
      return reponse(200, { id: '108487548091166', name: 'Leadership training Institute' });
    });

    const lu = await lireIdentifiantDuJeton('jeton-de-test');

    expect(lu).toEqual({ id: '108487548091166', name: 'Leadership training Institute' });
  });

  it('renvoie null si Meta ne donne pas d’identifiant', async () => {
    vi.stubGlobal('fetch', async () => reponse(200, {}));

    expect(await lireIdentifiantDuJeton('jeton-de-test')).toBeNull();
  });
});
