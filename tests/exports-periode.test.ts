import { describe, it, expect } from 'vitest';
import { validerPeriodeExport, PERIODE_MAX_JOURS, COLONNES_PUBLICATIONS } from '../src/lib/exports';

describe('Période d’export des publications', () => {
  it('accepte novembre à décembre', () => {
    expect(validerPeriodeExport({ from: '2026-11-01', to: '2026-12-31' })).toEqual({
      ok: true,
      valeur: { du: '2026-11-01', au: '2026-12-31', page: null },
    });
  });

  it('accepte un export sans dates (toutes les publications)', () => {
    expect(validerPeriodeExport({})).toEqual({ ok: true, valeur: { du: null, au: null, page: null } });
  });

  it('refuse un format de date incorrect', () => {
    expect(validerPeriodeExport({ from: '01/11/2026' }).ok).toBe(false);
  });

  it('refuse une date qui n’existe pas', () => {
    expect(validerPeriodeExport({ from: '2026-02-30' }).ok).toBe(false);
  });

  it('refuse une fin avant le début', () => {
    expect(validerPeriodeExport({ from: '2026-12-31', to: '2026-12-01' }).ok).toBe(false);
  });

  it('refuse une période plus longue que la limite', () => {
    expect(PERIODE_MAX_JOURS).toBe(400);
    expect(validerPeriodeExport({ from: '2025-01-01', to: '2026-12-31' }).ok).toBe(false);
  });

  it('n’accepte que les pages suivies : ni code inconnu, ni BTC, ni chemin', () => {
    expect(validerPeriodeExport({ page: '../secret' }).ok).toBe(false);
    expect(validerPeriodeExport({ page: 'xyz' }).ok).toBe(false);
    expect(validerPeriodeExport({ page: 'btc' }).ok).toBe(false);
    expect(validerPeriodeExport({ page: 'tetik-asako' }).ok).toBe(true);
    expect(validerPeriodeExport({ page: 'natiora-kely' }).ok).toBe(true);
  });

  it('ne contient ni responsable ni token', () => {
    expect(COLONNES_PUBLICATIONS.join('|').toLowerCase()).not.toMatch(/responsable|token/);
  });

  it('fournit la date locale et le taux en pourcentage', () => {
    expect(COLONNES_PUBLICATIONS).toContain('Date');
    expect(COLONNES_PUBLICATIONS).toContain('Taux d’engagement (%)');
  });
});
