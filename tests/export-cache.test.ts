import { describe, expect, it } from 'vitest';
import { creerCacheExport } from '../src/lib/export-cache';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('cache des exports lourds', () => {
  it('ne lance qu’un seul calcul pour des demandes identiques simultanées', async () => {
    const cache = creerCacheExport<number>(60_000);
    let appels = 0;
    const fabriquer = async () => {
      appels++;
      await pause(20);
      return 42;
    };
    const resultats = await Promise.all([
      cache.obtenir('x', fabriquer),
      cache.obtenir('x', fabriquer),
      cache.obtenir('x', fabriquer),
    ]);
    expect(resultats).toEqual([42, 42, 42]);
    expect(appels).toBe(1);
  });

  it('réutilise le résultat pendant sa durée de vie, puis le recalcule', async () => {
    let t = 0;
    const cache = creerCacheExport<string>(1_000, () => t);
    let appels = 0;
    const fabriquer = async () => {
      appels++;
      return `v${appels}`;
    };
    expect(await cache.obtenir('x', fabriquer)).toBe('v1');
    t = 500;
    expect(await cache.obtenir('x', fabriquer)).toBe('v1');
    t = 1_500;
    expect(await cache.obtenir('x', fabriquer)).toBe('v2');
  });

  it('exécute les calculs différents l’un après l’autre, jamais en parallèle', async () => {
    const cache = creerCacheExport<number>(60_000);
    let enCours = 0;
    let pic = 0;
    const fabriquer = (n: number) => async () => {
      enCours++;
      pic = Math.max(pic, enCours);
      await pause(15);
      enCours--;
      return n;
    };
    const resultats = await Promise.all([
      cache.obtenir('a', fabriquer(1)),
      cache.obtenir('b', fabriquer(2)),
      cache.obtenir('c', fabriquer(3)),
    ]);
    expect(resultats).toEqual([1, 2, 3]);
    expect(pic).toBe(1);
  });

  it('un calcul en échec ne bloque pas les suivants', async () => {
    const cache = creerCacheExport<number>(60_000);
    const echec = cache.obtenir('a', async () => {
      throw new Error('mémoire insuffisante');
    });
    const suite = cache.obtenir('b', async () => 7);
    await expect(echec).rejects.toThrow('mémoire insuffisante');
    await expect(suite).resolves.toBe(7);
  });

  it('vider() oublie les résultats gardés', async () => {
    const cache = creerCacheExport<number>(60_000);
    await cache.obtenir('a', async () => 1);
    expect(cache.nombreMemorises()).toBe(1);
    cache.vider();
    expect(cache.nombreMemorises()).toBe(0);
  });
});
