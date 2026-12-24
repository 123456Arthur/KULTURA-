// Repères de santé : dernière passe de collecte réussie et date d'expiration de la base gratuite.
// Les alertes qui en découlent sont tenues à jour à chaque lecture des alertes : elles s'ouvrent
// quand le problème apparaît et se referment seules quand il disparaît.
import { db } from './db';

/** Passes prévues toutes les 30 minutes : au-delà de deux heures sans passe réussie, la collecte est arrêtée. */
export const DELAI_COLLECTE_MS = 2 * 60 * 60 * 1000;
const CLE_PASSE = 'derniere_passe_reussie';
const JOURS_AVANT_ALERTE_BASE = 30;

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

function dateFr(date: Date): string {
  return date.toLocaleString('fr-FR', { timeZone: 'Indian/Antananarivo', dateStyle: 'short', timeStyle: 'short' });
}

/** Enregistre la réussite d'une passe (appelée par le worker quand la lecture des publications Meta aboutit). */
export async function marquerPasseReussie(maintenant: Date): Promise<void> {
  await db().query(
    `INSERT INTO sante (cle, valeur) VALUES ($1, $2)
       ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`,
    [CLE_PASSE, maintenant.toISOString()],
  );
}

export async function lirePasseReussie(): Promise<Date | null> {
  const { rows } = await db().query<{ valeur: string }>(`SELECT valeur FROM sante WHERE cle = $1`, [CLE_PASSE]);
  const ligne = rows[0];
  return ligne ? new Date(ligne.valeur) : null;
}

/** Ouvre, met à jour ou referme les alertes de santé selon l'état réel. */
export async function synchroniserAlertesSante(
  maintenant: Date,
  expirationBase: string | undefined = process.env.BASE_EXPIRE_LE,
): Promise<void> {
  const collecte = etatCollecte(await lirePasseReussie(), maintenant);
  await mettreAJourAlerte(
    'collecte_arretee',
    collecte.enRetard,
    collecte.depuis
      ? `Aucune collecte réussie depuis le ${dateFr(collecte.depuis)}. Vérifiez le planificateur GitHub Actions et le jeton Meta.`
      : 'Aucune collecte réussie n’est encore enregistrée. Vérifiez le planificateur GitHub Actions et le jeton Meta.',
  );

  const jours = expirationBase ? joursAvantExpiration(expirationBase, maintenant) : null;
  const alerteBase = jours !== null && jours <= JOURS_AVANT_ALERTE_BASE;
  await mettreAJourAlerte('base_expiration', alerteBase, messageBase(jours, expirationBase));
}

function messageBase(jours: number | null, expiration: string | undefined): string {
  if (jours === null || !expiration) return '';
  if (jours < 0) {
    return `La base de données gratuite a expiré le ${expiration}. Exportez une sauvegarde (Réglages), puis restaurez-la sur une nouvelle base.`;
  }
  return `La base de données gratuite expire dans ${jours} jour(s), le ${expiration}. Exportez une sauvegarde (Réglages), puis migrez-la.`;
}

async function mettreAJourAlerte(type: string, active: boolean, message: string): Promise<void> {
  const { rows } = await db().query<{ id: string }>(
    `SELECT id FROM alerts WHERE type = $1 AND statut <> 'resolue' ORDER BY id`,
    [type],
  );
  const ouverte = rows[0];
  if (active) {
    if (!ouverte) {
      await db().query(`INSERT INTO alerts (type, message) VALUES ($1, $2)`, [type, message]);
    } else {
      await db().query(`UPDATE alerts SET message = $2 WHERE id = $1`, [ouverte.id, message]);
    }
  } else if (ouverte) {
    await db().query(
      `UPDATE alerts SET statut = 'resolue', resolved_at = now() WHERE type = $1 AND statut <> 'resolue'`,
      [type],
    );
  }
}
