import { describe, expect, it } from 'vitest';
import { DELAI_COLLECTE_MS, etatCollecte, joursAvantExpiration } from '../src/lib/sante';

const maintenant = new Date('2026-12-24T12:00:00Z');

describe('santé : collecte arrêtée', () => {
  it('signale la collecte comme arrêtée tant qu’aucune passe n’a réussi', () => {
    expect(etatCollecte(null, maintenant)).toEqual({ enRetard: true, depuis: null });
  });

  it('considère une passe récente comme à jour', () => {
    const recente = new Date('2026-12-24T11:30:00Z');
    expect(etatCollecte(recente, maintenant).enRetard).toBe(false);
  });

  it('signale une passe plus ancienne que le délai', () => {
    const ancienne = new Date(maintenant.getTime() - DELAI_COLLECTE_MS - 1000);
    expect(etatCollecte(ancienne, maintenant).enRetard).toBe(true);
  });

  it('ignore une date enregistrée invalide et signale le retard', () => {
    expect(etatCollecte(new Date('pas une date'), maintenant).enRetard).toBe(true);
  });
});

describe('santé : expiration de la base', () => {
  it('compte les jours restants avant l’expiration', () => {
    expect(joursAvantExpiration('2027-01-17', maintenant)).toBe(24);
  });

  it('retourne un nombre négatif après l’expiration', () => {
    expect(joursAvantExpiration('2026-12-20', maintenant)).toBeLessThan(0);
  });

  it('retourne null pour une date invalide', () => {
    expect(joursAvantExpiration('pas-une-date', maintenant)).toBeNull();
  });
});
