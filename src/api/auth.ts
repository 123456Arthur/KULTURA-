// Authentification : mots de passe scrypt, sessions signées HMAC (sans stockage serveur de session).
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHmac } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pwd: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export type Role = 'administrateur' | 'editeur' | 'lecteur';

export interface Session {
  userId: string;
  role: Role;
  exp: number; // epoch secondes
}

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

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET doit contenir au moins 32 caractères.');
  return s;
}

export function creerSession(userId: string, role: Role): string {
  const heures = Number(process.env.SESSION_HEURES ?? 12);
  const charge: Session = { userId, role, exp: Math.floor(Date.now() / 1000) + heures * 3600 };
  const corps = Buffer.from(JSON.stringify(charge)).toString('base64url');
  const signature = createHmac('sha256', secret()).update(corps).digest('base64url');
  return `${corps}.${signature}`;
}

export function lireSession(jeton: string | undefined): Session | null {
  if (!jeton) return null;
  const [corps, signature] = jeton.split('.');
  if (!corps || !signature) return null;
  const attendu = createHmac('sha256', secret()).update(corps).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(attendu);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const charge = JSON.parse(Buffer.from(corps, 'base64url').toString('utf8')) as Session;
  if (charge.exp < Math.floor(Date.now() / 1000)) return null;
  return charge;
}

const RANG: Record<Role, number> = { lecteur: 1, editeur: 2, administrateur: 3 };

/** Vrai si le rôle a au moins le niveau demandé. */
export function aLeRole(session: Session | null, minimum: Role): boolean {
  return !!session && RANG[session.role] >= RANG[minimum];
}
