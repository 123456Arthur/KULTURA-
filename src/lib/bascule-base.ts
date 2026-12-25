// Préparation de la base au démarrage, et copie vers la nouvelle base (Neon).
//
// Règles de sécurité :
//  - La copie ne se fait qu'une fois : si la nouvelle base contient déjà des données, rien n'est copié.
//  - La copie est une seule transaction côté cible : en cas d'erreur, la cible revient à son état vide.
//  - La lecture de l'origine se fait dans un instantané cohérent (REPEATABLE READ, lecture seule).
//  - Chaque table est comparée avant validation (nombre de lignes et empreinte du contenu) ; une différence annule tout.
//  - Après validation, l'origine reçoit une marque « déplacée » : si quelqu'un la remet en service par erreur, le démarrage s'arrête.
import pg from 'pg';
import { baseActive, baseOrigine, optionsConnexion, type Base } from './base';
import { appliquerMigrations, migrationsAttendues } from './migrations';

/** Tables de l'exploitation : jamais copiées. Les sessions et tentatives repartent de zéro à la bascule. */
const TABLES_NON_COPIEES = new Set(['schema_migrations', 'sessions', 'tentatives_connexion']);
/** Table seedée par la migration 001 : la cible la vide avant la copie, pour reprendre les identifiants de l'origine. */
const TABLE_SEEDEE = 'pages';
const MARQUE_DEPLACEE = 'base_deplacee_vers';
/** pg accepte au plus 65 535 paramètres par requête. */
const MAX_PARAMETRES = 60000;
const LIGNES_MAX_PAR_LOT = 200;
/** Les lignes avec des photos (bytea) passent par petits lots, pour tenir en mémoire sur l'hébergement gratuit. */
const LIGNES_PAR_LOT_PHOTOS = 10;

export type Journal = (message: string) => void;
export type RapportTable = { nom: string; lignes: number };

type ColonneInfo = { nom: string; type: string; sequence: boolean };
type TableInfo = { nom: string; colonnes: ColonneInfo[]; cle: string[] };

const q = (identifiant: string): string => `"${identifiant.replace(/"/g, '""')}"`;

export async function connecter(base: Base): Promise<pg.Client> {
  const client = new pg.Client(optionsConnexion(base));
  await client.connect();
  // Mêmes réglages de texte des deux côtés : la comparaison par empreinte doit être exacte.
  await client.query(
    `SET TIME ZONE 'UTC'; SET DateStyle = 'ISO, YMD'; SET IntervalStyle = 'postgres';
     SET bytea_output = 'hex'; SET search_path TO public`,
  );
  return client;
}

/** Ordre de copie : chaque table après les tables dont elle dépend (clés étrangères). */
export function ordreDeCopie(noms: string[], dependances: [string, string][]): string[] {
  const restantes = new Map<string, Set<string>>(noms.map((n) => [n, new Set<string>()]));
  for (const [enfant, parent] of dependances) {
    // Une dépendance vers une table hors du périmètre copié n'empêche rien.
    if (enfant === parent || !restantes.has(parent)) continue;
    restantes.get(enfant)?.add(parent);
  }
  const ordre: string[] = [];
  while (restantes.size > 0) {
    const pretes = [...restantes].filter(([, deps]) => deps.size === 0).map(([nom]) => nom).sort();
    if (pretes.length === 0) {
      throw new Error(`Dépendances circulaires entre tables : ${[...restantes.keys()].join(', ')}`);
    }
    for (const nom of pretes) {
      ordre.push(nom);
      restantes.delete(nom);
    }
    for (const deps of restantes.values()) {
      for (const nom of pretes) deps.delete(nom);
    }
  }
  return ordre;
}

/** Décrit les tables copiables : colonnes (hors colonnes générées), clé primaire, colonnes à séquence, clés étrangères. */
async function decrireTables(client: pg.Client): Promise<{ tables: TableInfo[]; dependances: [string, string][] }> {
  const { rows: colonnes } = await client.query<{
    table_name: string; column_name: string; data_type: string; is_generated: string;
    column_default: string | null; is_identity: string;
  }>(
    `SELECT table_name, column_name, data_type, is_generated, column_default, is_identity
       FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position`,
  );
  const { rows: cles } = await client.query<{ table_name: string; column_name: string }>(
    `SELECT c.relname AS table_name, a.attname AS column_name
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
      WHERE n.nspname = 'public' AND i.indisprimary
      ORDER BY c.relname, array_position(i.indkey::int2[], a.attnum)`,
  );
  const { rows: fk } = await client.query<{ enfant: string; parent: string }>(
    `SELECT c.relname AS enfant, rc.relname AS parent
       FROM pg_constraint co
       JOIN pg_class c ON c.oid = co.conrelid
       JOIN pg_class rc ON rc.oid = co.confrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE co.contype = 'f' AND n.nspname = 'public'`,
  );
  const { rows: relations } = await client.query<{ nom: string }>(
    `SELECT c.relname AS nom
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'`,
  );

  const tables: TableInfo[] = relations
    .map((r) => r.nom)
    .filter((nom) => !TABLES_NON_COPIEES.has(nom))
    .sort()
    .map((nom) => {
      const cle = cles.filter((c) => c.table_name === nom).map((c) => c.column_name);
      if (cle.length === 0) throw new Error(`La table ${nom} n’a pas de clé primaire : copie impossible.`);
      const colonnesTable = colonnes
        .filter((c) => c.table_name === nom && c.is_generated !== 'ALWAYS')
        .map((c) => ({
          nom: c.column_name,
          type: c.data_type,
          sequence: (c.column_default ?? '').startsWith('nextval(') || c.is_identity === 'YES',
        }));
      return { nom, colonnes: colonnesTable, cle };
    });

  return { tables, dependances: fk.map((f) => [f.enfant, f.parent] as [string, string]) };
}

/** Lit un lot de lignes de l'origine, chaque valeur étant convertie en texte exact (dates au microseconde, photos en hexadécimal). */
async function lireLot(src: pg.Client, t: TableInfo, decalage: number, lot: number): Promise<(string | null)[][]> {
  const selection = t.colonnes.map((c) => `s.${q(c.nom)}::text`).join(', ');
  const ordre = t.cle.map(q).join(', ');
  // La sous-requête limite les lignes avant la conversion : seules les lignes du lot sont converties.
  const res = await src.query({
    text: `SELECT ${selection} FROM (SELECT * FROM ${q(t.nom)} ORDER BY ${ordre} LIMIT $1 OFFSET $2) AS s`,
    values: [lot, decalage],
    rowMode: 'array',
  });
  return res.rows as (string | null)[][];
}

/** Écrit un lot : chaque texte est reconverti par la base cible selon le type exact de la colonne. */
async function ecrireLot(dst: pg.Client, t: TableInfo, lignes: (string | null)[][]): Promise<void> {
  const n = t.colonnes.length;
  const valeurs: (string | null)[] = [];
  const groupes = lignes.map((ligne, i) => {
    if (ligne.length !== n) throw new Error(`Lot incohérent pour la table ${t.nom}.`);
    const marqueurs = ligne.map((valeur, j) => {
      valeurs.push(valeur);
      return `$${i * n + j + 1}`;
    });
    return `(${marqueurs.join(', ')})`;
  });
  await dst.query(
    `INSERT INTO ${q(t.nom)} (${t.colonnes.map((c) => q(c.nom)).join(', ')}) VALUES ${groupes.join(', ')}`,
    valeurs,
  );
}

async function copierTable(src: pg.Client, dst: pg.Client, t: TableInfo): Promise<number> {
  const avecPhotos = t.colonnes.some((c) => c.type === 'bytea');
  const lot = avecPhotos
    ? LIGNES_PAR_LOT_PHOTOS
    : Math.max(1, Math.min(LIGNES_MAX_PAR_LOT, Math.floor(MAX_PARAMETRES / t.colonnes.length)));
  let total = 0;
  for (;;) {
    const lignes = await lireLot(src, t, total, lot);
    if (lignes.length === 0) break;
    await ecrireLot(dst, t, lignes);
    total += lignes.length;
    if (lignes.length < lot) break;
  }
  return total;
}

/** Nombre de lignes et empreinte du contenu (somme ordonnée des empreintes de chaque ligne). */
async function empreinte(client: pg.Client, nom: string): Promise<{ lignes: number; empreinte: string }> {
  const { rows } = await client.query<{ lignes: number; empreinte: string }>(
    `SELECT count(*)::int AS lignes,
            coalesce(md5(string_agg(md5(t::text), ',' ORDER BY md5(t::text))), '') AS empreinte
       FROM ${q(nom)} AS t`,
  );
  return rows[0] ?? { lignes: 0, empreinte: '' };
}

async function verifierOrigineAJour(src: pg.Client): Promise<void> {
  const { rows } = await src.query<{ nom: string }>(`SELECT nom FROM schema_migrations`);
  const appliquees = new Set(rows.map((r) => r.nom));
  const manquantes = migrationsAttendues().filter((nom) => !appliquees.has(nom));
  if (manquantes.length > 0) {
    throw new Error(`La base d’origine n’est pas à jour (${manquantes.join(', ')}). Déploie d’abord la version actuelle.`);
  }
}

/** Vrai si l'origine a été déplacée vers la nouvelle base (marque posée après une copie réussie). */
export async function origineDeplacee(client: pg.Client): Promise<boolean> {
  const { rows } = await client.query(`SELECT 1 FROM sante WHERE cle = $1`, [MARQUE_DEPLACEE]);
  return rows.length > 0;
}

async function marquerOrigineDeplacee(origine: Base): Promise<void> {
  const client = await connecter(origine);
  try {
    await client.query(
      `INSERT INTO sante (cle, valeur) VALUES ($1, 'nouvelle')
         ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`,
      [MARQUE_DEPLACEE],
    );
  } finally {
    await client.end();
  }
}

/**
 * Remplit la base cible à partir de l'origine si la cible ne contient encore aucune donnée utile.
 * Renvoie le rapport de copie, ou null si la cible était déjà remplie (rien n'est lu dans l'origine dans ce cas).
 */
export async function copierVersNouvelleBase(origine: Base, cible: Base, journal: Journal): Promise<RapportTable[] | null> {
  const dst = await connecter(cible);
  try {
    await appliquerMigrations(dst);
    const { tables: tablesCible } = await decrireTables(dst);
    let lignesUtiles = 0;
    for (const t of tablesCible.filter((x) => x.nom !== TABLE_SEEDEE)) {
      const { rows } = await dst.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${q(t.nom)}`);
      lignesUtiles += rows[0]?.n ?? 0;
    }
    if (lignesUtiles > 0) {
      journal('La nouvelle base contient déjà des données : aucune copie n’est faite.');
      return null;
    }

    const src = await connecter(origine);
    const rapport: RapportTable[] = [];
    try {
      await src.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await verifierOrigineAJour(src);
      const { tables, dependances } = await decrireTables(src);
      const parNom = new Map(tables.map((t) => [t.nom, t]));
      const ordre = ordreDeCopie(tables.map((t) => t.nom), dependances)
        .map((nom) => parNom.get(nom))
        .filter((t): t is TableInfo => t !== undefined);

      // Toutes les tables de la cible sont vidées (y compris les tables non copiées, pour respecter les clés étrangères).
      const toutesCible = (await dst.query<{ nom: string }>(
        `SELECT c.relname AS nom FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'`,
      )).rows.map((r) => q(r.nom));

      await dst.query('BEGIN');
      try {
        await dst.query(`TRUNCATE ${toutesCible.join(', ')}`);
        for (const t of ordre) {
          journal(`Copie de ${t.nom}…`);
          rapport.push({ nom: t.nom, lignes: await copierTable(src, dst, t) });
        }
        for (const t of ordre) {
          for (const c of t.colonnes.filter((x) => x.sequence)) {
            await dst.query(
              `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE(MAX(${q(c.nom)}), 0) + 1, false) FROM ${q(t.nom)}`,
              [t.nom, c.nom],
            );
          }
        }
        for (const t of ordre) {
          const a = await empreinte(src, t.nom);
          const b = await empreinte(dst, t.nom);
          if (a.lignes !== b.lignes || a.empreinte !== b.empreinte) {
            throw new Error(
              `Vérification échouée pour ${t.nom} : ${a.lignes} ligne(s) à l’origine, ${b.lignes} dans la nouvelle base.`,
            );
          }
        }
        await dst.query('COMMIT');
      } catch (err) {
        await dst.query('ROLLBACK');
        throw err;
      }
    } finally {
      await src.query('ROLLBACK').catch(() => undefined);
      await src.end();
    }

    // La copie est validée : l'origine est marquée, pour qu'elle ne redevienne jamais la base active par erreur.
    try {
      await marquerOrigineDeplacee(origine);
    } catch (err) {
      journal(`Attention : la marque de déplacement n’a pas pu être posée sur l’ancienne base (${(err as Error).message}).`);
    }
    return rapport;
  } finally {
    await dst.end();
  }
}

/**
 * Point d'entrée au démarrage. Sans NOUVELLE_BASE_URL : migrations sur l'origine, et arrêt si l'origine a été déplacée.
 * Avec NOUVELLE_BASE_URL : migrations sur la nouvelle base, puis copie unique si elle est vide.
 */
export async function preparerBase(env: NodeJS.ProcessEnv = process.env, journal: Journal = console.log): Promise<void> {
  const active = baseActive(env);
  if (active.cible === 'origine') {
    const client = await connecter(active);
    try {
      const appliquees = await appliquerMigrations(client);
      journal(`Base d’origine : migrations ${appliquees.length > 0 ? appliquees.join(', ') : 'déjà à jour'}.`);
      if (await origineDeplacee(client)) {
        throw new Error(
          'Cette base a été déplacée vers la nouvelle base. Renseigne NOUVELLE_BASE_URL : ne supprime jamais cette variable.',
        );
      }
    } finally {
      await client.end();
    }
    return;
  }
  const rapport = await copierVersNouvelleBase(baseOrigine(env), active, journal);
  if (rapport) {
    const total = rapport.reduce((somme, t) => somme + t.lignes, 0);
    journal(`Copie terminée et vérifiée : ${total} lignes dans ${rapport.length} tables.`);
  } else {
    journal('Base active : nouvelle base (NOUVELLE_BASE_URL).');
  }
}
