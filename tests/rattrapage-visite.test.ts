import { describe, expect, it } from 'vitest';
import { DELAI_ENTRE_TENTATIVES_MS, DELAI_RATTRAPAGE_MS, doitLancerRattrapage } from '../src/lib/rattrapage-visite';

const MINUTE = 60 * 1000;
const maintenant = Date.parse('2026-12-26T12:00:00Z');
const base = { derniereTentative: 0, maintenant, enCours: false };

describe('rattrapage de la collecte à la visite', () => {
  it('ne lance rien si une passe tourne déjà', () => {
    expect(doitLancerRattrapage({ ...base, derniereReussie: new Date(maintenant - 5 * 60 * MINUTE), enCours: true })).toBe(false);
  });

  it('lance une passe quand la dernière passe réussie date de plus d’une heure', () => {
    expect(doitLancerRattrapage({ ...base, derniereReussie: new Date(maintenant - DELAI_RATTRAPAGE_MS) })).toBe(true);
  });

  it('ne lance rien quand la dernière passe réussie est récente', () => {
    expect(doitLancerRattrapage({ ...base, derniereReussie: new Date(maintenant - 10 * MINUTE) })).toBe(false);
  });

  it('lance une passe quand aucune passe n’a jamais réussi', () => {
    expect(doitLancerRattrapage({ ...base, derniereReussie: null })).toBe(true);
  });

  it('traite une date invalide comme une collecte jamais réussie', () => {
    expect(doitLancerRattrapage({ ...base, derniereReussie: new Date('pas une date') })).toBe(true);
  });

  it('attend 15 minutes entre deux déclenchements, même si la collecte reste en retard', () => {
    expect(doitLancerRattrapage({ ...base, derniereReussie: null, derniereTentative: maintenant - 5 * MINUTE })).toBe(false);
    expect(doitLancerRattrapage({ ...base, derniereReussie: null, derniereTentative: maintenant - DELAI_ENTRE_TENTATIVES_MS })).toBe(true);
  });
});
