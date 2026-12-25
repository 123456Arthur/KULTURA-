// Authentification : mots de passe scrypt, sessions révocables stockées en base, limitation des tentatives.
// Le jeton de session est aléatoire ; seule son empreinte HMAC est conservée en base.
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db } from '../lib/db';
import type { RoleCompte } from '../lib/securite';

const scrypt = promisify(scryptCb) as (pwd: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export type Role = RoleCompte;

export async function hacherMotDePasse(motDePasse: string): Promise<string> {
  const sel = randomBytes(16);
  const cle = await scrypt(motDePasse, sel, 64);
  return `scrypt$${sel.toString('base64')}$${cle.toString('base64')}`;
}

export async function verifierMotDePasse(motDePasse: string, stocke: string): Promise<boolean> {
  const [schema, selB64, cleB64] = stocke.split('$');
  if (schema !== 'scrypt' || !selB64 || !cleB64) return false;
  const attendu = Buffer.from(cleB64, 'base64');
  const calcule = await scrypt(motDePasse, Buffer.from(selB64, 'base64'), attendu.length);
  return timingSafeEqual(attendu, calcule);
}

let factice: Promise<string> | null = null;

/** Hachage factice : une adresse inconnue coûte autant qu'une adresse connue, sans révéler laquelle existe. */
export function hachageFactice(): Promise<string> {
  factice ??= hacherMotDePasse(randomBytes(24).toString('hex'));
  return factice;
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET doit contenir au moins 32 caractères.');
  return s;
}

/** Empreinte stockée à la place du jeton : une fuite de la base ne donne aucun cookie utilisable. */
function empreinte(jeton: string): string {
  return createHmac('sha256', secret()).update(jeton).digest('hex');
}

const INACTIVITE_MINUTES = 120;
const FENETRE_MINUTES = 15;
/** Échecs avant blocage : 5 pour une adresse e-mail, 30 pour une adresse IP, dans la fenêtre. */
export const SEUIL_COMPTE = 5;
export const SEUIL_ADRESSE_IP = 30;

/** Durée absolue d'une session, en secondes (SESSION_HEURES borné entre 1 et 24 h ; 12 h par défaut). */
export function dureeSessionSecondes(): number {
  const heures = Number(process.env.SESSION_HEURES ?? 12);
  const bornees = Number.isFinite(heures) ? Math.min(Math.max(heures, 1), 24) : 12;
  return Math.round(bornees * 3600);
}

export interface SessionCourante {
  userId: string;
  role: Role;
  nom: string;
  email: string;
  doitChangerMotDePasse: boolean;
  /** Le propriétaire du site est le seul à gérer les comptes. */
  proprietaire: boolean;
}

/** Crée une session pour le compte ; renvoie le jeton à placer dans le cookie. */
export async function creerSession(userId: string): Promise<string> {
  const jeton = randomBytes(32).toString('base64url');
  await db().query(
    `INSERT INTO sessions (id_jeton, user_id, expire_le)
     VALUES ($1, $2, now() + ($3::int * interval '1 second'))`,
    [empreinte(jeton), userId, dureeSessionSecondes()],
  );
  return jeton;
}

/** Relit la session en base à chaque requête : compte actif, session non révoquée, non expirée, non inactive. */
export async function lireSession(jeton: string | undefined): Promise<SessionCourante | null> {
  if (!jeton || jeton.length > 200) return null;
  const id = empreinte(jeton);
  const { rows } = await db().query(
    `SELECT u.id, u.role, u.nom, u.email, u.doit_changer_mot_de_passe, u.proprietaire,
            s.derniere_activite < now() - interval '1 minute' AS a_rafraichir
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id_jeton = $1
        AND s.revoquee_le IS NULL
        AND s.expire_le > now()
        AND s.derniere_activite > now() - ($2::int * interval '1 minute')
        AND u.actif`,
    [id, INACTIVITE_MINUTES],
  );
  const r = rows[0];
  if (!r) return null;
  if (r.a_rafraichir) {
    await db().query(`UPDATE sessions SET derniere_activite = now() WHERE id_jeton = $1`, [id]);
  }
  return {
    userId: r.id,
    role: r.role,
    nom: r.nom,
    email: r.email,
    doitChangerMotDePasse: r.doit_changer_mot_de_passe,
    proprietaire: r.proprietaire,
  };
}

export async function revoquerSession(jeton: string | undefined): Promise<void> {
  if (!jeton || jeton.length > 200) return;
  await db().query(`UPDATE sessions SET revoquee_le = now() WHERE id_jeton = $1 AND revoquee_le IS NULL`, [empreinte(jeton)]);
}

/** Déconnecte tous les appareils d'un compte (mot de passe changé, compte désactivé, rôle modifié). */
export async function revoquerSessionsDuCompte(userId: string): Promise<void> {
  await db().query(`UPDATE sessions SET revoquee_le = now() WHERE user_id = $1 AND revoquee_le IS NULL`, [userId]);
}

/** Retire les sessions expirées depuis plus d'une semaine. */
export async function nettoyerSessions(): Promise<void> {
  await db().query(`DELETE FROM sessions WHERE expire_le < now() - interval '7 days'`);
}

/** Minutes d'attente si l'une des clés est bloquée, sinon null. */
export async function blocageConnexion(cles: string[]): Promise<number | null> {
  await db().query(
    `DELETE FROM tentatives_connexion
      WHERE cle = ANY($1::text[])
        AND premier_echec < now() - ($2::int * interval '1 minute')
        AND (bloque_jusqu IS NULL OR bloque_jusqu <= now())`,
    [cles, FENETRE_MINUTES],
  );
  const { rows } = await db().query(
    `SELECT ceil(extract(epoch FROM (max(bloque_jusqu) - now())) / 60)::int AS minutes
       FROM tentatives_connexion
      WHERE cle = ANY($1::text[]) AND bloque_jusqu > now()`,
    [cles],
  );
  const minutes = rows[0]?.minutes;
  return typeof minutes === 'number' && minutes > 0 ? minutes : null;
}

/** Compte un échec pour chaque clé ; atteindre le seuil bloque la clé pendant la fenêtre. */
export async function enregistrerEchecConnexion(echecs: { cle: string; seuil: number }[]): Promise<void> {
  for (const { cle, seuil } of echecs) {
    await db().query(
      `INSERT INTO tentatives_connexion (cle, echecs, premier_echec) VALUES ($1, 1, now())
       ON CONFLICT (cle) DO UPDATE SET
         echecs = tentatives_connexion.echecs + 1,
         bloque_jusqu = CASE WHEN tentatives_connexion.echecs + 1 >= $2::int
                             THEN now() + ($3::int * interval '1 minute')
                             ELSE tentatives_connexion.bloque_jusqu END`,
      [cle, seuil, FENETRE_MINUTES],
    );
  }
}

export async function effacerEchecsConnexion(cle: string): Promise<void> {
  await db().query(`DELETE FROM tentatives_connexion WHERE cle = $1`, [cle]);
}

const RANG: Record<Role, number> = { lecteur: 1, editeur: 2, administrateur: 3 };

/** Vrai si la session a au moins le rôle demandé. */
export function aLeRole(session: { role: Role } | null, minimum: Role): boolean {
  return !!session && RANG[session.role] >= RANG[minimum];
}
