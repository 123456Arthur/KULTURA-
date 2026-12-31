import { describe, expect, it } from 'vitest';
import { tauxConcurrent, validerPublicationConcurrente } from '../src/lib/veille';

describe('veille : date de publication avec fuseau', () => {
  it('refuse une date sans fuseau horaire', () => {
    const r = validerPublicationConcurrente({ publie_le: '2026-12-28T19:30', format: 'photo' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toContain('fuseau');
  });

  it('accepte un fuseau explicite et le convertit en UTC', () => {
    const r = validerPublicationConcurrente({ publie_le: '2026-12-28T19:30+03:00', format: 'photo' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.valeur.publieLe.toISOString()).toBe('2026-12-28T16:30:00.000Z');
  });

  it('accepte la forme Z et ignore les espaces autour de la date', () => {
    const r = validerPublicationConcurrente({ publie_le: '  2026-12-28T16:30:00Z  ' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.valeur.publieLe.toISOString()).toBe('2026-12-28T16:30:00.000Z');
  });
});

describe('veille : données vides', () => {
  it('traite un champ fait seulement d’espaces comme absent', () => {
    const r = validerPublicationConcurrente({ publie_le: '2026-12-28T19:30+03:00', likes: '   ', comments: '2', shares: '' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.valeur.likes).toBeNull();
      expect(r.valeur.comments).toBe(2);
      expect(r.valeur.shares).toBeNull();
    }
  });
});

describe('taux concurrent', () => {
  it('se calcule seulement avec toutes les données et des abonnés positifs', () => {
    expect(tauxConcurrent({ likes: 10, comments: 2, shares: 3, abonnes: 100 })).toBeCloseTo(0.15, 5);
    expect(tauxConcurrent({ likes: 10, comments: 2, shares: 3, abonnes: null })).toBeNull();
    expect(tauxConcurrent({ likes: 10, comments: 2, shares: 3, abonnes: 0 })).toBeNull();
  });
});
