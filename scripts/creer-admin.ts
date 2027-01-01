// Crée le premier administrateur, qui devient le propriétaire du site.
//   npx tsx scripts/creer-admin.ts --si-absent
//      Ne fait rien si un administrateur existe déjà. C'est le mode du démarrage sur Render : la variable
//      ADMIN_MOT_DE_PASSE ne remplace jamais le mot de passe choisi dans l'application.
//   Récupération seulement, en cas de mot de passe oublié du propriétaire :
//      REINITIALISER_PROPRIETAIRE=oui, avec ADMIN_EMAIL = adresse du propriétaire et un nouvel ADMIN_MOT_DE_PASSE.
//      Le propriétaire devra le remplacer à la connexion. Supprime REINITIALISER_PROPRIETAIRE ensuite.
// Variables : ADMIN_EMAIL, ADMIN_NOM, ADMIN_MOT_DE_PASSE (12 caractères minimum), DATABASE_URL, NOUVELLE_BASE_URL si elle existe.
import { createHmac, randomBytes, scryptSync } from 'node:crypto';
import pg from 'pg';
import { baseActive, optionsConnexion } from '../src/lib/base';

const { ADMIN_EMAIL, ADMIN_NOM, ADMIN_MOT_DE_PASSE } = process.env;
const siAbsent = process.argv.includes('--si-absent');
const reinitialiserProprietaire = process.env.REINITIALISER_PROPRIETAIRE === 'oui';
const manquantes = ['ADMIN_EMAIL', 'ADMIN_NOM', 'ADMIN_MOT_DE_PASSE'].filter((nom) => !process.env[nom]);

const client = new pg.Client(optionsConnexion(baseActive()));
await client.connect();
await client.query(`SET TIME ZONE 'UTC'`);

async function terminer(code: number, message?: string): Promise<never> {
  if (message) (code === 0 ? console.log : console.error)(message);
  await client.end();
  process.exit(code);
}

if (siAbsent && !reinitialiserProprietaire) {
  const { rows } = await client.query(`SELECT 1 FROM users WHERE role = 'administrateur' LIMIT 1`);
  if (rows.length > 0) await terminer(0, 'Un administrateur existe déjà : aucune création.');
}
if (manquantes.length > 0) {
  if (siAbsent) await terminer(0, `Aucun administrateur créé : ${manquantes.join(', ')} non renseigné(s).`);
  await terminer(1, `Variables requises : ${manquantes.join(', ')}`);
}
if ((ADMIN_MOT_DE_PASSE as string).length < 12) {
  await terminer(1, 'Le mot de passe doit contenir au moins 12 caractères.');
}

const email = (ADMIN_EMAIL as string).trim().toLowerCase();
const sel = randomBytes(16);
const cle = scryptSync(ADMIN_MOT_DE_PASSE as string, sel, 64);
const hash = `scrypt$${sel.toString('base64')}$${cle.toString('base64')}`;

if (reinitialiserProprietaire) {
  // Récupération : seul le propriétaire existant peut être réinitialisé par cette voie.
  const { rows } = await client.query(`SELECT id FROM users WHERE email = $1 AND proprietaire`, [email]);
  if (rows.length === 0) {
    await terminer(1, 'REINITIALISER_PROPRIETAIRE : ADMIN_EMAIL ne correspond pas au propriétaire du site.');
  }
  // Une seule fois par mot de passe : si la variable reste dans Render, les redémarrages suivants
  // ne remplacent pas le mot de passe choisi ensuite dans l'application. L'empreinte est une HMAC
  // à clé secrète : le mot de passe n'est jamais stocké, même haché sans sel.
  const cleEmpreinte = process.env.SESSION_SECRET ?? process.env.TOKEN_ENCRYPTION_KEY ?? '';
  if (cleEmpreinte.length < 32) {
    await terminer(1, 'REINITIALISER_PROPRIETAIRE : SESSION_SECRET est requis pour n’appliquer la réinitialisation qu’une fois.');
  }
  const empreinte = createHmac('sha256', cleEmpreinte).update(`${email}\n${ADMIN_MOT_DE_PASSE}`).digest('hex');
  const dejaFaite = await client.query(
    `SELECT 1 FROM sante WHERE cle = 'reinitialisation_proprietaire' AND valeur = $1`,
    [empreinte],
  );
  if (dejaFaite.rows.length > 0) {
    await terminer(0, 'Réinitialisation du propriétaire déjà appliquée avec ce mot de passe : rien à faire. ' +
      'Supprime REINITIALISER_PROPRIETAIRE et ADMIN_MOT_DE_PASSE dans Render.');
  }
  await client.query(
    `INSERT INTO sante (cle, valeur) VALUES ('reinitialisation_proprietaire', $1)
     ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`,
    [empreinte],
  );
  await client.query(
    `UPDATE users SET password_hash = $2, doit_changer_mot_de_passe = true, actif = true WHERE id = $1`,
    [rows[0].id, hash],
  );
  await client.query(`UPDATE sessions SET revoquee_le = now() WHERE revoquee_le IS NULL AND user_id = $1`, [rows[0].id]);
  await terminer(0, `Mot de passe du propriétaire réinitialisé : ${email}.\n` +
    'ATTENTION : supprime REINITIALISER_PROPRIETAIRE dans Render, sinon le mot de passe sera réinitialisé à chaque démarrage.');
}

// Aucun écrasement : une adresse déjà utilisée ne reçoit jamais de droits d'administrateur par ce script.
const { rows: existant } = await client.query(`SELECT 1 FROM users WHERE email = $1`, [email]);
if (existant.length > 0) {
  await terminer(1, 'Cette adresse est déjà utilisée par un compte : aucun administrateur créé ni modifié.');
}
await client.query(
  `INSERT INTO users (email, nom, password_hash, role, proprietaire, doit_changer_mot_de_passe)
   VALUES ($1, $2, $3, 'administrateur', NOT EXISTS (SELECT 1 FROM users WHERE proprietaire), true)`,
  [email, ADMIN_NOM, hash],
);
await terminer(0, `Administrateur prêt : ${email}. Il devra changer son mot de passe à la première connexion.`);
