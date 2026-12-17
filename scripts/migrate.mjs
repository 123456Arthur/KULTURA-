// Applique les migrations SQL dans l'ordre, une seule fois chacune.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const dossier = join(racine, 'migrations');

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL est requis.');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: url,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
});
await client.connect();

await client.query(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    nom text PRIMARY KEY,
    applique_at timestamptz NOT NULL DEFAULT now()
  )
`);

const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.sql')).sort();
for (const fichier of fichiers) {
  const { rowCount } = await client.query('SELECT 1 FROM schema_migrations WHERE nom = $1', [fichier]);
  if (rowCount && rowCount > 0) {
    console.log(`déjà appliquée : ${fichier}`);
    continue;
  }
  const sql = readFileSync(join(dossier, fichier), 'utf8');
  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (nom) VALUES ($1)', [fichier]);
    await client.query('COMMIT');
    console.log(`appliquée : ${fichier}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`échec : ${fichier}`, err);
    process.exit(1);
  }
}

await client.end();
console.log('migrations terminées');
