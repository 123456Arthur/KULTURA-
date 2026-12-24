// Repères de santé : dernière passe de collecte réussie et date d'expiration de la base gratuite.
// Les alertes qui en découlent sont tenues à jour par alertes.ts (synchronisées après chaque passe).
import { db, type Requete } from './db';

/** Passes prévues toutes les 30 minutes : au-delà de deux heures sans passe réussie, la collecte est arrêtée. */
export const DELAI_COLLECTE_MS = 2 * 60 * 60 * 1000;
const CLE_PASSE = 'derniere_passe_reussie';

export type EtatCollecte = { enRetard: boolean; depuis: Date | null };

/** Fonction pure : la collecte est en retard si aucune passe réussie n'est enregistrée depuis plus du délai. */
export function etatCollecte(derniere: Date | null, maintenant: Date): EtatCollecte {
  if (!derniere || Number.isNaN(derniere.getTime())) return { enRetard: true, depuis: null };
  return { enRetard: maintenant.getTime() - derniere.getTime() > DELAI_COLLECTE_MS, depuis: derniere };
}

/** Fonction pure : jours entiers restants avant une date AAAA-MM-JJ (négatif si dépassée), null si la date est invalide. */
export function joursAvantExpiration(expiration: string, maintenant: Date): number | null {
  const fin = Date.parse(expiration);
  if (Number.isNaN(fin)) return null;
  return Math.ceil((fin - maintenant.getTime()) / 86_400_000);
}

/** Enregistre la réussite d'une passe (appelée par le worker quand la lecture des publications Meta aboutit). */
export async function marquerPasseReussie(maintenant: Date): Promise<void> {
  await db().query(
    `INSERT INTO sante (cle, valeur) VALUES ($1, $2)
       ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`,
    [CLE_PASSE, maintenant.toISOString()],
  );
}

/** Date de la dernière passe réussie, lue dans la transaction de synchronisation des alertes. */
export async function lirePasseReussie(q: Requete): Promise<Date | null> {
  const { rows } = await q.query<{ valeur: string }>(`SELECT valeur FROM sante WHERE cle = $1`, [CLE_PASSE]);
  const ligne = rows[0];
  return ligne ? new Date(ligne.valeur) : null;
}
