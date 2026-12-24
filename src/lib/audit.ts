// Journal de sécurité (table audit_logs). Aucun mot de passe, jeton ni clé n'est jamais écrit ici.
import { db } from './db';

export async function auditer(
  userId: string | null,
  action: string,
  cible: string | null,
  details?: Record<string, unknown>,
): Promise<void> {
  await db().query(
    `INSERT INTO audit_logs (user_id, action, cible, details) VALUES ($1, $2, $3, $4::jsonb)`,
    [userId, action, cible, details ? JSON.stringify(details) : null],
  );
}
