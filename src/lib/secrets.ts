// Chiffrement des tokens Meta (AES-256-GCM). La clé vient de l'environnement, jamais du code.
// TOKEN_ENCRYPTION_KEY peut être n'importe quelle chaîne aléatoire d'au moins 32 caractères :
// elle est ramenée à 32 octets par SHA-256. Render la génère automatiquement.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function cle(): Buffer {
  const secret = process.env.TOKEN_ENCRYPTION_KEY ?? '';
  if (secret.length < 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY doit contenir au moins 32 caractères.');
  }
  return createHash('sha256').update(secret, 'utf8').digest();
}

/** Retourne iv (12) + tag (16) + texte chiffré, en Buffer. */
export function chiffrer(clair: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cle(), iv);
  const enc = Buffer.concat([c.update(clair, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function dechiffrer(donnees: Buffer): string {
  const iv = donnees.subarray(0, 12);
  const tag = donnees.subarray(12, 28);
  const enc = donnees.subarray(28);
  const d = createDecipheriv('aes-256-gcm', cle(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
