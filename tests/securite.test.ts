import { describe, it, expect } from 'vitest';
import {
  adresseValide, estRole, genererMotDePasseTemporaire, lireDateSaisie, verifierPolitiqueMotDePasse,
} from '../src/lib/securite';

describe('Politique des mots de passe', () => {
  it('refuse un mot de passe de moins de 12 caractères', () => {
    expect(verifierPolitiqueMotDePasse('Court-1234')).toMatch(/au moins 12/);
  });

  it('accepte une phrase solide', () => {
    expect(verifierPolitiqueMotDePasse('Une-phrase-solide-2027')).toBeNull();
  });

  it('refuse un mot courant, même au milieu d’une formule plus longue', () => {
    expect(verifierPolitiqueMotDePasse('MonAzerty-2027-xyz')).toMatch(/mot trop courant/);
  });

  it('refuse un mot de passe qui reprend la partie locale de l’adresse e-mail', () => {
    expect(verifierPolitiqueMotDePasse('ArthurDaiki05-solide', 'arthurdaiki05@gmail.com')).toMatch(/adresse e-mail/);
  });

  it('refuse une répétition et un mot de passe uniquement numérique', () => {
    expect(verifierPolitiqueMotDePasse('aaaaaaaaaaaaaaaa')).toMatch(/répété/);
    expect(verifierPolitiqueMotDePasse('123456789012345')).toMatch(/chiffres/);
  });

  it('refuse un mot de passe de plus de 128 caractères', () => {
    expect(verifierPolitiqueMotDePasse('a1B'.repeat(50))).toMatch(/128 caractères/);
  });
});

describe('Mot de passe temporaire', () => {
  it('respecte la politique, compte 16 caractères et n’utilise aucun caractère ambigu', () => {
    for (let i = 0; i < 20; i++) {
      const mdp = genererMotDePasseTemporaire();
      expect(mdp).toHaveLength(16);
      expect(verifierPolitiqueMotDePasse(mdp)).toBeNull();
      expect(mdp).not.toMatch(/[ilo01IO]/);
    }
  });

  it('ne se répète pas d’un tirage à l’autre', () => {
    const lot = new Set(Array.from({ length: 50 }, () => genererMotDePasseTemporaire()));
    expect(lot.size).toBe(50);
  });
});

describe('Validation des saisies', () => {
  it('reconnaît une adresse e-mail plausible', () => {
    expect(adresseValide('a@b.co')).toBe(true);
    expect(adresseValide('pas-un-mail')).toBe(false);
    expect(adresseValide('a@b')).toBe(false);
    expect(adresseValide(`${'a'.repeat(196)}@b.co`)).toBe(false);
  });

  it('reconnaît un rôle de compte connu', () => {
    expect(estRole('administrateur')).toBe(true);
    expect(estRole('root')).toBe(false);
    expect(estRole(42)).toBe(false);
  });

  it('lit une date saisie ou la signale comme invalide', () => {
    expect(lireDateSaisie(undefined)).toBeNull();
    expect(lireDateSaisie('')).toBeNull();
    expect(lireDateSaisie('2026-11-01')).toBeInstanceOf(Date);
    expect(lireDateSaisie('2026-11-01T00:00:00+03:00')).toBeInstanceOf(Date);
    expect(lireDateSaisie('hier')).toBe('invalide');
    expect(lireDateSaisie('2026-13-45')).toBe('invalide');
    expect(lireDateSaisie(42)).toBe('invalide');
  });
});
