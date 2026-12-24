// Connexion PostgreSQL partagée (API et worker).
import pg from 'pg';

const { Pool } = pg;

/** Requêtes SQL d'un client de connexion : pool ou client de transaction. */
export type Requete = Pick<pg.PoolClient, 'query'>;

let pool: pg.Pool | null = null;

export function db(): pg.Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL est requis.');
    pool = new Pool({
      connectionString: url,
      max: 10,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
    });
  }
  return pool;
}

export async function fermer(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
