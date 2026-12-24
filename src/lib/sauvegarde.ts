// Sauvegarde complète et restauration idempotente.
// Le fichier contient toutes les données de l'application, sauf les comptes (mots de passe) et les
// sessions. Le token Meta reste chiffré : pour le restaurer, la clé TOKEN_ENCRYPTION_KEY doit être la même.
// La restauration n'ajoute que les lignes absentes : elle peut être relancée sans créer de doublon.
import { db } from './db';

export const FORMAT_SAUVEGARDE = 'pilotage-reseaux-sauvegarde';
export const VERSION_SAUVEGARDE = 1;

/** Tables sauvegardées, dans l'ordre de restauration (chaque parent avant ses enfants). */
export const TABLES_SAUVEGARDE: readonly string[] = [
  'responsables',
  'pages',
  'objectives',
  'competitors',
  'ideas',
  'posts',
  'metric_snapshots',
  'page_follower_snapshots',
  'medias',
  'alerts',
  'jobs',
  'job_runs',
  'audit_logs',
];

/** Dépendances parent → enfant : vérifiées par les tests, pour garder l'ordre de restauration juste. */
export const DEPENDANCES: ReadonlyArray<readonly [parent: string, enfant: string]> = [
  ['responsables', 'pages'],
  ['pages', 'objectives'],
  ['pages', 'ideas'],
  ['pages', 'posts'],
  ['posts', 'metric_snapshots'],
  ['pages', 'page_follower_snapshots'],
  ['pages', 'medias'],
  ['posts', 'medias'],
  ['pages', 'alerts'],
  ['posts', 'alerts'],
  ['jobs', 'job_runs'],
];

/** Colonnes qui pointent vers la table users : exportées vides, pour ne jamais recréer de compte. */
const COLONNES_MASQUEES: Readonly<Record<string, readonly string[]>> = {
  ideas: ['auteur_id'],
  audit_logs: ['user_id'],
};

/** Tables dont l'identifiant est une série : leur compteur est recalé après la restauration. */
const TABLES_AVEC_SERIE = [
  'alerts',
  'audit_logs',
  'job_runs',
  'jobs',
  'medias',
  'metric_snapshots',
  'page_follower_snapshots',
];

export type SauvegardeDonnees = {
  format: string;
  version: number;
  cree_le: string;
  tables: Record<string, unknown[]>;
};

export type ResultatRestauration = Record<string, { lues: number; ajoutees: number }>;

export async function construireSauvegarde(): Promise<SauvegardeDonnees> {
  const tables: Record<string, unknown[]> = {};
  for (const table of TABLES_SAUVEGARDE) {
    const masque = Object.fromEntries((COLONNES_MASQUEES[table] ?? []).map((colonne) => [colonne, null]));
    const { rows } = await db().query<{ lignes: unknown[] }>(
      `SELECT coalesce(json_agg(to_jsonb(t) || $1::jsonb), '[]'::json) AS lignes FROM ${table} t`,
      [JSON.stringify(masque)],
    );
    tables[table] = rows[0]?.lignes ?? [];
  }
  return { format: FORMAT_SAUVEGARDE, version: VERSION_SAUVEGARDE, cree_le: new Date().toISOString(), tables };
}

/** Vérifie la forme du fichier avant toute écriture. Retourne la liste des problèmes (vide si correct). */
export function verifierSauvegarde(donnees: unknown): string[] {
  if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) {
    return ['Le fichier ne contient pas de sauvegarde.'];
  }
  const d = donnees as Partial<SauvegardeDonnees>;
  const erreurs: string[] = [];
  if (d.format !== FORMAT_SAUVEGARDE) erreurs.push('Ce fichier n’est pas une sauvegarde de Pilotage réseaux.');
  if (d.version !== VERSION_SAUVEGARDE) erreurs.push(`Version de sauvegarde non prise en charge : ${String(d.version)}.`);
  if (!d.tables || typeof d.tables !== 'object' || Array.isArray(d.tables)) {
    erreurs.push('Les tables sont absentes du fichier.');
    return erreurs;
  }
  for (const [nom, lignes] of Object.entries(d.tables)) {
    if (!TABLES_SAUVEGARDE.includes(nom)) {
      erreurs.push(`Table inconnue : ${nom}.`);
    } else if (!Array.isArray(lignes) || lignes.some((ligne) => !ligne || typeof ligne !== 'object' || Array.isArray(ligne))) {
      erreurs.push(`Contenu invalide pour la table ${nom}.`);
    }
  }
  return erreurs;
}

/** Restauration refusée par la base : des données déjà présentes s'y opposent. Rien n'a été écrit. */
export class ErreurRestauration extends Error {}

/** Restaure dans une seule transaction : en cas d'erreur, rien n'est écrit. */
export async function restaurerSauvegarde(donnees: SauvegardeDonnees): Promise<ResultatRestauration> {
  const client = await db().connect();
  const resultat: ResultatRestauration = {};
  try {
    await client.query('BEGIN');
    // Les migrations créent les 7 pages avec leurs propres identifiants : ces pages d'amorçage sont remplacées
    // par celles de la sauvegarde (même code). Si elles ont déjà des données rattachées, la clé étrangère refuse.
    if ((donnees.tables.pages ?? []).length > 0) {
      await client.query(
        `DELETE FROM pages p USING json_populate_recordset(NULL::pages, $1::json) s WHERE p.code = s.code AND p.id <> s.id`,
        [JSON.stringify(donnees.tables.pages)],
      );
    }
    for (const table of TABLES_SAUVEGARDE) {
      const lignes = donnees.tables[table] ?? [];
      if (lignes.length === 0) {
        resultat[table] = { lues: 0, ajoutees: 0 };
        continue;
      }
      const { rowCount } = await client.query(
        `INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::json) ON CONFLICT DO NOTHING`,
        [JSON.stringify(lignes)],
      );
      resultat[table] = { lues: lignes.length, ajoutees: rowCount ?? 0 };
    }
    for (const table of TABLES_AVEC_SERIE) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), coalesce((SELECT max(id) FROM ${table}), 0) + 1, false)`,
      );
    }
    await client.query('COMMIT');
    return resultat;
  } catch (err) {
    await client.query('ROLLBACK');
    if ((err as { code?: string }).code === '23503') {
      throw new ErreurRestauration(
        'La base contient déjà des données liées aux pages : restaurez la sauvegarde sur une base neuve. Aucune donnée n’a été modifiée.',
      );
    }
    throw err;
  } finally {
    client.release();
  }
}
