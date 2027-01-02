// Programme de la semaine fixé : le premier calcul d'une semaine commencée est gardé, pour que le plan ne bouge plus
// en cours de semaine (ce qui a été copié le lundi reste vrai jusqu'au dimanche). Quand le calcul change en cours de
// semaine, seuls les jours à venir prennent les nouvelles règles ; les jours passés et aujourd'hui ne bougent pas.
// La colonne version dit quel calcul l'a produit. Les programmes de plus de 120 jours sont effacés.
import { db } from './db';

export type ProgrammeFixe<T> = { contenu: T; calculeLe: string; version: number };

/** Le programme déjà fixé pour cette page et cette semaine (par cette version du calcul ou une plus ancienne), ou null.
 *  Un programme fixé ne change plus, même quand le calcul change : la nouvelle version vaut dès le lundi suivant. */
export async function lireProgrammeFixe<T>(pageId: string, lundi: string, version: number): Promise<ProgrammeFixe<T> | null> {
  const { rows } = await db().query<{ contenu: T; calcule_le: Date; version: number }>(
    `SELECT contenu, calcule_le, version FROM programmes_semaine WHERE page_id = $1 AND lundi = $2::date AND version <= $3`,
    [pageId, lundi, version],
  );
  const ligne = rows[0];
  return ligne ? { contenu: ligne.contenu, calculeLe: new Date(ligne.calcule_le).toISOString(), version: Number(ligne.version) } : null;
}

/** Remplace un programme fixé par une version plus ancienne du calcul (jamais une version égale ou plus récente). */
export async function mettreAJourProgramme<T>(pageId: string, lundi: string, contenu: T, version: number): Promise<ProgrammeFixe<T> | null> {
  const { rows } = await db().query<{ contenu: T; calcule_le: Date; version: number }>(
    `UPDATE programmes_semaine SET contenu = $3::jsonb, version = $4, calcule_le = now()
      WHERE page_id = $1 AND lundi = $2::date AND version < $4
      RETURNING contenu, calcule_le, version`,
    [pageId, lundi, JSON.stringify(contenu), version],
  );
  const ligne = rows[0];
  return ligne ? { contenu: ligne.contenu, calculeLe: new Date(ligne.calcule_le).toISOString(), version: Number(ligne.version) } : null;
}

/** Fixe le programme de la semaine s'il ne l'est pas encore, et renvoie celui qui fait foi (le premier enregistré). */
export async function fixerProgramme<T>(pageId: string, lundi: string, contenu: T, version: number): Promise<ProgrammeFixe<T>> {
  const { rows } = await db().query<{ contenu: T; calcule_le: Date; version: number }>(
    `INSERT INTO programmes_semaine (page_id, lundi, contenu, version) VALUES ($1, $2::date, $3::jsonb, $4)
     ON CONFLICT (page_id, lundi) DO NOTHING
     RETURNING contenu, calcule_le, version`,
    [pageId, lundi, JSON.stringify(contenu), version],
  );
  const enregistre = rows[0];
  if (enregistre) {
    // Gardés 120 jours : le Débrief remonte 8 semaines au choix, plus 6 semaines d'historique.
    await db().query(`DELETE FROM programmes_semaine WHERE lundi < $1::date - interval '120 days'`, [lundi]);
    return { contenu: enregistre.contenu, calculeLe: new Date(enregistre.calcule_le).toISOString(), version: Number(enregistre.version) };
  }
  // Déjà fixé (par une autre passe, ou par une version plus récente du calcul après un retour en arrière) :
  // c'est celui-là qui fait foi, quelle que soit sa version.
  const { rows: existants } = await db().query<{ contenu: T; calcule_le: Date; version: number }>(
    `SELECT contenu, calcule_le, version FROM programmes_semaine WHERE page_id = $1 AND lundi = $2::date`,
    [pageId, lundi],
  );
  const existant = existants[0];
  if (!existant) return { contenu, calculeLe: new Date().toISOString(), version };
  return { contenu: existant.contenu, calculeLe: new Date(existant.calcule_le).toISOString(), version: Number(existant.version) };
}
