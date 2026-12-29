import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../src/api/server';

/** Seules routes accessibles sans session : connexion, déconnexion, réinitialisation par lien, santé du service. */
const PUBLIQUES = new Set([
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'POST /api/auth/mot-de-passe-oublie',
  'POST /api/auth/reinitialisation/verifier',
  'POST /api/auth/reinitialiser',
  'GET /api/sante',
]);

/** Toutes les routes déclarées dans src/api, lues dans le code : une nouvelle route est testée automatiquement. */
function routesDeclarees(): string[] {
  const dossier = join(process.cwd(), 'src/api');
  const code = readdirSync(dossier)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => readFileSync(join(dossier, f), 'utf8'))
    .join('\n');
  const trouvees = new Set<string>();
  for (const [, methode = '', modele = ''] of code.matchAll(/app\.(get|post|put|patch|delete)\(\s*'(\/api\/[^']+)'/g)) {
    trouvees.add(`${methode.toUpperCase()} ${modele}`);
  }
  return [...trouvees].sort();
}

afterAll(async () => {
  await app.close();
});

describe('accès : toute route protégée refuse les appels sans session', () => {
  const routes = routesDeclarees();

  it('couvre l’ensemble de l’API', () => {
    expect(routes.length).toBeGreaterThan(30);
  });

  for (const cle of routes.filter((r) => !PUBLIQUES.has(r))) {
    it(`${cle} refuse sans session`, async () => {
      const [methode, modele] = cle.split(' ') as [string, string];
      const url = modele
        .replace(':code', 'natiora-kely')
        .replace(':kind', 'profil')
        .replace(':id', '00000000-0000-4000-8000-000000000001');
      const reponse = await app.inject({
        method: methode as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url,
        payload: methode === 'GET' ? undefined : {},
      });
      expect([401, 403], `${cle} → ${reponse.statusCode}`).toContain(reponse.statusCode);
    });
  }
});
