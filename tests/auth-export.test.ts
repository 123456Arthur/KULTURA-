import { describe, it, expect, beforeAll } from 'vitest';
import { hacherMotDePasse, verifierMotDePasse, creerSession, lireSession, aLeRole } from '../src/api/auth';
import { versCsv, LIBELLE_INDISPONIBLE } from '../src/lib/exports';
import { chiffrer, dechiffrer } from '../src/lib/secrets';
import { nomUtilisateurDepuisUrl } from '../src/worker/meta';

beforeAll(() => {
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
});

describe('Mots de passe', () => {
  it('vérifie le bon mot de passe et rejette le mauvais', async () => {
    const h = await hacherMotDePasse('motdepasse-solide-12');
    expect(await verifierMotDePasse('motdepasse-solide-12', h)).toBe(true);
    expect(await verifierMotDePasse('mauvais', h)).toBe(false);
  });
});

describe('Sessions et rôles', () => {
  it('lit une session valide', () => {
    const jeton = creerSession('u1', 'editeur');
    expect(lireSession(jeton)?.role).toBe('editeur');
  });

  it('rejette une session dont la signature a été altérée', () => {
    const jeton = creerSession('u1', 'lecteur');
    const altere = jeton.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    expect(lireSession(altere)).toBeNull();
  });

  it('applique la hiérarchie des rôles', () => {
    const admin = lireSession(creerSession('u', 'administrateur'));
    const lecteur = lireSession(creerSession('u', 'lecteur'));
    expect(aLeRole(admin, 'editeur')).toBe(true);
    expect(aLeRole(lecteur, 'editeur')).toBe(false);
    expect(aLeRole(null, 'lecteur')).toBe(false);
  });
});

describe('Chiffrement des tokens', () => {
  it('chiffre puis restitue le texte d\'origine', () => {
    expect(dechiffrer(chiffrer('EAAB-secret'))).toBe('EAAB-secret');
  });

  it('ne stocke jamais le texte en clair', () => {
    expect(chiffrer('EAAB-secret').toString('utf8')).not.toContain('EAAB-secret');
  });

  it('refuse une clé trop courte', () => {
    const avant = process.env.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY = 'court';
    expect(() => chiffrer('x')).toThrow(/32 caractères/);
    process.env.TOKEN_ENCRYPTION_KEY = avant;
  });
});

describe('Exports CSV', () => {
  it('écrit « Donnée indisponible » pour une valeur absente, jamais 0', () => {
    const csv = versCsv(['page', 'likes'], [{ page: 'Tsidika', likes: null }]);
    expect(csv).toContain(`Tsidika;${LIBELLE_INDISPONIBLE}`);
  });

  it('neutralise l\'injection de formules', () => {
    const csv = versCsv(['page'], [{ page: '=HYPERLINK("x")' }]);
    expect(csv).toContain("'=HYPERLINK");
  });
});

describe('Identifiants de page', () => {
  it('extrait le nom d\'utilisateur d\'une URL', () => {
    expect(nomUtilisateurDepuisUrl('https://web.facebook.com/gazetytsidika')).toBe('gazetytsidika');
    expect(nomUtilisateurDepuisUrl('https://web.facebook.com/FaniloMpandraharaha')).toBe('FaniloMpandraharaha');
  });

  it('ne tente pas de résoudre une URL profile.php', () => {
    expect(nomUtilisateurDepuisUrl('https://web.facebook.com/profile.php?id=100067532443440')).toBeNull();
  });
});
