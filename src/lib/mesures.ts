// Historique des mesures : une ligne par passage (capture à 36 h, import, actualisation automatique ou manuelle).
// Une mesure n’écrase jamais une autre : l’évolution d’une publication reste lisible dans le temps.
import { db } from './db';
import { ageEnHeures } from './actualisation';

export type OrigineMesure = 'capture_36h' | 'import' | 'actualisation' | 'manuelle';

export interface MesureAEnregistrer {
  likes: number | null;
  comments: number | null;
  shares: number | null;
  views: number | null;
  reach: number | null;
  followersAtCapture: number | null;
  engagementRate: number | null;
  denominateurType: 'portee' | 'abonnes' | null;
  donneesIndisponibles: string[];
}

/** Ajoute une mesure à l’historique. Deux mesures d’une même publication à un même instant ne sont jamais doublées. */
export async function enregistrerMesure(
  publication: { id: string; publieLe: Date },
  mesure: MesureAEnregistrer,
  origine: OrigineMesure,
  instant: Date,
): Promise<void> {
  const age = Math.round(ageEnHeures(publication.publieLe, instant) * 100) / 100;
  await db().query(
    `INSERT INTO mesures_publication
       (post_id, mesure_le, age_heures, origine, likes, comments, shares, views, reach, followers_at_capture,
        engagement_rate, denominateur_type, donnees_indisponibles)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (post_id, mesure_le) DO NOTHING`,
    [
      publication.id, instant.toISOString(), age, origine,
      mesure.likes, mesure.comments, mesure.shares, mesure.views, mesure.reach, mesure.followersAtCapture,
      mesure.engagementRate, mesure.denominateurType, mesure.donneesIndisponibles,
    ],
  );
}
