// Programme de la semaine fixé : le premier calcul d'une semaine commencée est gardé, pour que le plan ne bouge plus
// en cours de semaine (ce qui a été copié le lundi reste vrai jusqu'au dimanche), même quand le calcul change.
// La colonne version dit quel calcul l'a produit. Les programmes de plus de 120 jours sont effacés.
import { db } from './db';

export type ProgrammeFixe<T> = { contenu: T; calculeLe: string };

/** Le programme déjà fixé pour cette page et cette semaine (par cette version du calcul ou une plus ancienne), ou null.
 *  Un programme fixé ne change plus, même quand le calcul change : la nouvelle version vaut dès le lundi suivant. */
export async function lireProgrammeFixe<T>(pageId: string, lundi: string, version: number): Promise<ProgrammeFixe<T> | null> {
  const { rows } = await db().query<{ contenu: T; calcule_le: Date }>(
    `SELECT contenu, calcule_le FROM programmes_semaine WHERE page_id = $1 AND lundi = $2::date AND version <= $3`,
    [pageId, lundi, version],
  );
  const ligne = rows[0];
  return ligne ? { contenu: ligne.contenu, calculeLe: new Date(ligne.calcule_le).toISOString() } : null;
}

/** Fixe le programme de la semaine s'il ne l'est pas encore, et renvoie celui qui fait foi (le premier enregistré). */
export async function fixerProgramme<T>(pageId: string, lundi: string, contenu: T, version: number): Promise<ProgrammeFixe<T>> {
  const { rows } = await db().query<{ contenu: T; calcule_le: Date }>(
    `INSERT INTO programmes_semaine (page_id, lundi, contenu, version) VALUES ($1, $2::date, $3::jsonb, $4)
     ON CONFLICT (page_id, lundi) DO NOTHING
     RETURNING contenu, calcule_le`,
    [pageId, lundi, JSON.stringify(contenu), version],
  );
  const enregistre = rows[0];
  if (enregistre) {
    // Gardés 120 jours : le Débrief remonte 8 semaines au choix, plus 6 semaines d'historique.
    await db().query(`DELETE FROM programmes_semaine WHERE lundi < $1::date - interval '120 days'`, [lundi]);
    return { contenu: enregistre.contenu, calculeLe: new Date(enregistre.calcule_le).toISOString() };
  }
  const existant = await lireProgrammeFixe<T>(pageId, lundi, version);
  if (!existant) throw new Error('Programme de la semaine introuvable après son enregistrement.');
  return existant;
}
