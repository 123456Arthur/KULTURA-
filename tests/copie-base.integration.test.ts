// Copie vers la nouvelle base, sur deux bases locales jetables. Ignoré sans les deux variables :
//   DATABASE_URL_COPIE_SOURCE  base d'origine (de test)
//   DATABASE_URL_COPIE_CIBLE   base vide, qui recevra la copie
import { describe, it, expect } from 'vitest';
import pg from 'pg';
import { copierVersNouvelleBase } from '../src/lib/bascule-base';
import type { Base } from '../src/lib/base';

const SOURCE = process.env.DATABASE_URL_COPIE_SOURCE ?? '';
const CIBLE = process.env.DATABASE_URL_COPIE_CIBLE ?? '';
const LOCALE = (url: string) => ['127.0.0.1', 'localhost'].includes(new URL(url).hostname);
const AVEC = Boolean(SOURCE && CIBLE) && LOCALE(SOURCE) && LOCALE(CIBLE) && SOURCE !== CIBLE;

async function requete<T = Record<string, unknown>>(url: string, sql: string): Promise<T[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query(sql)).rows as T[];
  } finally {
    await client.end();
  }
}

describe.skipIf(!AVEC)('Copie vers la nouvelle base', () => {
  it('copie toutes les tables, vérifie chaque table, puis ne recopie jamais une base déjà remplie', async () => {
    const origine: Base = { url: SOURCE, tls: false, cible: 'origine' };
    const cible: Base = { url: CIBLE, tls: false, cible: 'nouvelle' };
    const messages: string[] = [];

    const rapport = await copierVersNouvelleBase(origine, cible, (m) => messages.push(m));
    expect(rapport).not.toBeNull();
    expect(rapport?.some((t) => t.nom === 'posts')).toBe(true);

    // Comparaison indépendante de la copie : mêmes lignes, mêmes octets de photos, mêmes migrations.
    for (const table of ['users', 'pages', 'posts', 'medias', 'metric_snapshots', 'alerts', 'audit_logs']) {
      const a = await requete<{ n: number }>(SOURCE, `SELECT count(*)::int AS n FROM ${table}`);
      const b = await requete<{ n: number }>(CIBLE, `SELECT count(*)::int AS n FROM ${table}`);
      expect(b[0]?.n, table).toBe(a[0]?.n);
    }
    const octetsSource = await requete<{ o: string }>(SOURCE, `SELECT coalesce(sum(octet_length(contenu)), 0)::text AS o FROM medias`);
    const octetsCible = await requete<{ o: string }>(CIBLE, `SELECT coalesce(sum(octet_length(contenu)), 0)::text AS o FROM medias`);
    expect(octetsCible[0]?.o).toBe(octetsSource[0]?.o);

    const migrations = await requete<{ n: number }>(CIBLE, `SELECT count(*)::int AS n FROM schema_migrations`);
    expect(migrations[0]?.n).toBeGreaterThanOrEqual(9);

    // Les séquences reprennent après les identifiants copiés : pas de collision à l'insertion suivante.
    const suivant = await requete<{ n: string }>(CIBLE, `SELECT (nextval(pg_get_serial_sequence('medias', 'id')))::text AS n`);
    const maxId = await requete<{ n: string }>(CIBLE, `SELECT coalesce(max(id), 0)::text AS n FROM medias`);
    expect(Number(suivant[0]?.n)).toBeGreaterThan(Number(maxId[0]?.n));

    // Deuxième passage : la cible est remplie, donc rien n'est lu ni copié.
    expect(await copierVersNouvelleBase(origine, cible, () => undefined)).toBeNull();
    expect(messages.some((m) => m.startsWith('Copie de posts'))).toBe(true);
  });
});
