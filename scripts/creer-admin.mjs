// Crée le premier administrateur.
//   node scripts/creer-admin.mjs              crée ou met à jour l'administrateur (mot de passe remplacé)
//   node scripts/creer-admin.mjs --si-absent  ne fait rien si un administrateur existe déjà (utilisé au démarrage sur Render)
// Variables : DATABASE_URL, ADMIN_EMAIL, ADMIN_NOM, ADMIN_MOT_DE_PASSE (12 caractères minimum).
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';

const scrypt = promisify(scryptCb);
const { ADMIN_EMAIL, ADMIN_NOM, ADMIN_MOT_DE_PASSE, DATABASE_URL } = process.env;
const siAbsent = process.argv.includes('--si-absent');
const manquantes = ['ADMIN_EMAIL', 'ADMIN_NOM', 'ADMIN_MOT_DE_PASSE'].filter((nom) => !process.env[nom]);

if (!DATABASE_URL) {
  console.error('DATABASE_URL est requis.');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
});
await client.connect();

async function quitter(code) {
  await client.end();
  process.exit(code);
}

if (siAbsent) {
  const { rows } = await client.query(`SELECT 1 FROM users WHERE role = 'administrateur' LIMIT 1`);
  if (rows.length > 0) {
    console.log('Un administrateur existe déjà : aucune création.');
    await quitter(0);
  }
  if (manquantes.length > 0) {
    console.log(`Aucun administrateur créé : ${manquantes.join(', ')} non renseigné(s).`);
    await quitter(0);
  }
}

if (manquantes.length > 0) {
  console.error(`Variables requises : ${manquantes.join(', ')}`);
  await quitter(1);
}
if (ADMIN_MOT_DE_PASSE.length < 12) {
  console.error('Le mot de passe doit contenir au moins 12 caractères.');
  await quitter(1);
}

const sel = randomBytes(16);
const cle = await scrypt(ADMIN_MOT_DE_PASSE, sel, 64);
const hash = `scrypt$${sel.toString('base64')}$${cle.toString('base64')}`;

await client.query(
  `INSERT INTO users (email, nom, password_hash, role) VALUES ($1, $2, $3, 'administrateur')
   ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'administrateur', actif = true`,
  [ADMIN_EMAIL.trim().toLowerCase(), ADMIN_NOM, hash],
);
// Les sessions ouvertes avec l'ancien mot de passe sont fermées.
await client.query(
  `UPDATE sessions SET revoquee_le = now()
    WHERE revoquee_le IS NULL AND user_id = (SELECT id FROM users WHERE email = $1)`,
  [ADMIN_EMAIL.trim().toLowerCase()],
);
await client.end();
console.log(`Administrateur prêt : ${ADMIN_EMAIL}`);
