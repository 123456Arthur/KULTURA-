import { afterAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { fermerAlertesDonneesIndisponibles, heuresDepuis } from '../src/lib/alertes';
import { db, fermer } from '../src/lib/db';

describe('alertes : heures écoulées', () => {
  const maintenant = new Date('2026-12-26T08:00:00Z');

  it('compte les heures entières', () => {
    expect(heuresDepuis(new Date('2026-12-26T03:55:00Z'), maintenant)).toBe(4);
  });

  it('ne renvoie jamais une valeur négative', () => {
    expect(heuresDepuis(new Date('2026-12-26T09:00:00Z'), maintenant)).toBe(0);
  });
});

const BASE_LOCALE = Boolean(process.env.DATABASE_URL)
  && ['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL as string).hostname);

describe.skipIf(!BASE_LOCALE)('alertes : nettoyage des anciennes alertes « donnée indisponible »', () => {
  const marque = `test-${randomBytes(4).toString('hex')}`;

  afterAll(async () => {
    await db().query(`DELETE FROM alerts WHERE message LIKE $1`, [`${marque}%`]);
    await fermer();
  });

  it('ferme les anciennes alertes ouvertes sans toucher aux autres', async () => {
    await db().query(
      `INSERT INTO alerts (type, message) VALUES ('donnee_indisponible', $1), ('base_expiration', $2)`,
      [`${marque} métriques`, `${marque} base`],
    );
    await fermerAlertesDonneesIndisponibles(db());
    const { rows } = await db().query<{ type: string; statut: string }>(
      `SELECT type, statut FROM alerts WHERE message LIKE $1 ORDER BY type`,
      [`${marque}%`],
    );
    expect(rows).toEqual([
      { type: 'base_expiration', statut: 'ouverte' },
      { type: 'donnee_indisponible', statut: 'resolue' },
    ]);
  });
});
