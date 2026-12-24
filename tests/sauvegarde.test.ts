import { describe, expect, it } from 'vitest';
import { DEPENDANCES, FORMAT_SAUVEGARDE, TABLES_SAUVEGARDE, verifierSauvegarde } from '../src/lib/sauvegarde';

describe('sauvegarde : ordre de restauration', () => {
  it('restaure chaque table parent avant ses tables enfants', () => {
    for (const [parent, enfant] of DEPENDANCES) {
      expect(TABLES_SAUVEGARDE.indexOf(parent)).toBeGreaterThanOrEqual(0);
      expect(TABLES_SAUVEGARDE.indexOf(enfant)).toBeGreaterThan(TABLES_SAUVEGARDE.indexOf(parent));
    }
  });

  it('n’exporte jamais les comptes ni les sessions', () => {
    expect(TABLES_SAUVEGARDE).not.toContain('users');
    expect(TABLES_SAUVEGARDE).not.toContain('sessions');
  });
});

describe('sauvegarde : vérification du fichier avant restauration', () => {
  const valide = {
    format: FORMAT_SAUVEGARDE,
    version: 1,
    cree_le: '2026-12-24T00:00:00.000Z',
    tables: { pages: [{ code: 'natiora-kely' }], posts: [] },
  };

  it('accepte une sauvegarde correcte', () => {
    expect(verifierSauvegarde(valide)).toEqual([]);
  });

  it('refuse un fichier d’un autre format', () => {
    expect(verifierSauvegarde({ ...valide, format: 'autre-chose' }).join(' ')).toContain('pas une sauvegarde');
  });

  it('refuse une version inconnue', () => {
    expect(verifierSauvegarde({ ...valide, version: 2 }).join(' ')).toContain('Version de sauvegarde');
  });

  it('refuse une table inconnue, par exemple les comptes', () => {
    expect(verifierSauvegarde({ ...valide, tables: { users: [] } }).join(' ')).toContain('Table inconnue : users');
  });

  it('refuse un contenu qui n’est pas une liste de lignes', () => {
    expect(verifierSauvegarde({ ...valide, tables: { pages: 'texte' } }).join(' ')).toContain('Contenu invalide');
    expect(verifierSauvegarde({ ...valide, tables: { pages: [42] } }).join(' ')).toContain('Contenu invalide');
  });

  it('refuse une valeur qui n’est pas un objet', () => {
    expect(verifierSauvegarde(null)).toHaveLength(1);
    expect(verifierSauvegarde([valide])).toHaveLength(1);
  });
});
