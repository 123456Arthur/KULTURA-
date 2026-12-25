// Connexion PostgreSQL partagée (API et worker). La base active est choisie dans base.ts.
import pg from 'pg';
import { baseActive, optionsConnexion } from './base';

/** Requêtes SQL d'un client de connexion : pool ou client de transaction. */
export type Requete = Pick<pg.PoolClient, 'query'>;

let pool: pg.Pool | null = null;

export function db(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({ ...optionsConnexion(baseActive()), max: 10 });
  }
  return pool;
}

export async function fermer(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
