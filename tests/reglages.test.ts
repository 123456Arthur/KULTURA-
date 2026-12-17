import { describe, it, expect, beforeAll } from 'vitest';
import { validerReglages } from '../src/lib/reglages';
import { app } from '../src/api/server';

beforeAll(() => {
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
});

describe('Validation des réglages d\'une page', () => {
  it('accepte une saisie complète et plausible', () => {
    expect(validerReglages({ token: 'EAAB' + 'x'.repeat(60), statut: 'actif', followers_cibles: 6300 })).toEqual([]);
  });

  it('accepte une saisie vide : rien n\'est modifié', () => {
    expect(validerReglages({})).toEqual([]);
  });

  it('refuse un token trop court ou contenant un espace', () => {
    expect(validerReglages({ token: 'court' })).not.toEqual([]);
    expect(validerReglages({ token: 'EAAB xxxxxxxxxxxxxxxxxxxxxxxxxxxx' })).not.toEqual([]);
  });

  it('refuse un statut inconnu', () => {
    expect(validerReglages({ statut: 'btc' })).not.toEqual([]);
  });

  it('refuse un objectif nul, négatif ou non numérique', () => {
    expect(validerReglages({ followers_cibles: 0 })).not.toEqual([]);
    expect(validerReglages({ followers_cibles: -5 })).not.toEqual([]);
    expect(validerReglages({ followers_cibles: 'beaucoup' })).not.toEqual([]);
  });
});

describe('Modification des réglages réservée à l\'administrateur', () => {
  it('refuse sans session (401)', async () => {
    const r = await app.inject({
      method: 'PUT',
      url: '/api/pages/natiora-kely/reglages',
      payload: { statut: 'actif' },
    });
    expect(r.statusCode).toBe(401);
  });
});
