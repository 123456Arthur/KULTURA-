// Migrations SQL : appliquées dans l'ordre, une seule fois chacune, chacune dans sa propre transaction.
// Un verrou de session empêche deux démarrages simultanés de les appliquer en même temps.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

export const DOSSIER_MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');
const VERROU_MIGRATIONS = 7310421;

/** Liste des fichiers de migration présents dans le dépôt, triés. */
export function migrationsAttendues(dossier = DOSSIER_MIGRATIONS): string[] {
  return readdirSync(dossier).filter((f) => f.endsWith('.sql')).sort();
}

/** Renvoie les noms des migrations appliquées pendant cet appel. */
export async function appliquerMigrations(client: pg.Client, dossier = DOSSIER_MIGRATIONS): Promise<string[]> {
  await client.query(`SELECT pg_advisory_lock($1)`, [VERROU_MIGRATIONS]);
  const appliquees: string[] = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        nom text PRIMARY KEY,
        applique_at timestamptz NOT NULL DEFAULT now()
      )`);
    for (const fichier of migrationsAttendues(dossier)) {
      const { rowCount } = await client.query('SELECT 1 FROM schema_migrations WHERE nom = $1', [fichier]);
      if (rowCount && rowCount > 0) continue;
      const sql = readFileSync(join(dossier, fichier), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (nom) VALUES ($1)', [fichier]);
        await client.query('COMMIT');
        appliquees.push(fichier);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration en échec : ${fichier} (${(err as Error).message})`);
      }
    }
  } finally {
    await client.query(`SELECT pg_advisory_unlock($1)`, [VERROU_MIGRATIONS]);
  }
  return appliquees;
}
