// Reprise des insights manquants.
//
// Les captures faites avant la correction n'ont ni portée ni vues : Meta a retiré la métrique utilisée jusqu'ici.
// Cette reprise relit ces publications par petit lot, à chaque passe de collecte. Une valeur reprise est lue après
// la capture, donc elle peut être plus élevée que la valeur à 36 h. La date de reprise est gardée dans raw_response.
import { db } from '../lib/db';
import { dechiffrer } from '../lib/secrets';
import { tauxEngagement, type DenominateurType } from '../lib/calculs';
import { lireInsightsPost, type InsightsLus } from './meta';

/** Publications relues à chaque passe : un appel à Meta par publication dans le cas normal. */
export const LIMITE_REPRISE_PAR_PASSE = Math.max(1, Math.floor(Number(process.env.REPRISE_INSIGHTS_PAR_PASSE) || 150));
/** Après ce nombre de lectures sans résultat complet, une publication n'est plus relue à chaque passe. */
export const TENTATIVES_MAX_INSIGHTS = 3;
/** Pause entre deux publications : évite les salves d'appels qui déclenchent les limites de Meta. */
const DELAI_ENTRE_APPELS_MS = 250;

export interface LigneIncomplete {
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  views: number | null;
  followers_at_capture: number | null;
  donnees_indisponibles: string[];
  raw_response: Record<string, unknown> | null;
}

export interface MiseAJourInsights {
  reach: number | null;
  views: number | null;
  engagementRate: number | null;
  denominateurType: DenominateurType | null;
  donneesIndisponibles: string[];
  complete: boolean;
  raw: Record<string, unknown>;
}

/**
 * Fusionne une lecture d'insights dans un snapshot existant. Une valeur déjà enregistrée n'est jamais remplacée.
 * Le taux d'engagement est recalculé dès que la portée est connue. La liste des indisponibles est mise à jour.
 */
export function fusionnerInsights(ligne: LigneIncomplete, lu: InsightsLus, maintenant: Date): MiseAJourInsights {
  const reach = ligne.reach ?? lu.reach;
  const views = ligne.views ?? lu.views;
  const eng = tauxEngagement(
    { likes: ligne.likes, comments: ligne.comments, shares: ligne.shares },
    reach,
    ligne.followers_at_capture,
  );
  const indisponibles = new Set(ligne.donnees_indisponibles ?? []);
  if (reach === null) indisponibles.add('reach');
  else indisponibles.delete('reach');
  if (views === null) indisponibles.add('views');
  else indisponibles.delete('views');

  return {
    reach,
    views,
    engagementRate: eng.engagementRate,
    denominateurType: eng.denominateurType,
    donneesIndisponibles: [...indisponibles],
    complete: reach !== null && views !== null,
    raw: {
      tentatives_insights: Number(ligne.raw_response?.tentatives_insights ?? 0) + 1,
      erreurs_insights: lu.erreurs,
      insights_reprises_le: maintenant.toISOString(),
    },
  };
}

export interface ResultatReprise {
  examinees: number;
  completees: number;
  /** Vrai si Meta a signalé une panne ou une limite : le reste du lot attendra la passe suivante. */
  interrompue_par_meta: boolean;
}

interface LigneSnapshot extends LigneIncomplete {
  id: string;
  post_meta_id: string;
  token_chiffre: Buffer;
}

/**
 * Relit un petit lot de publications dont la portée ou les vues manquent. Seules les pages actives, hors BTC,
 * sont concernées (même filtre que la collecte). Une panne de Meta arrête le lot sans consommer de tentative.
 */
export async function reprendreInsightsManquants(
  limite = LIMITE_REPRISE_PAR_PASSE,
  lire: (postId: string, token: string) => Promise<InsightsLus> = lireInsightsPost,
  maintenant = new Date(),
): Promise<ResultatReprise> {
  const { rows } = await db().query<LigneSnapshot>(
    `SELECT s.id, s.likes, s.comments, s.shares, s.reach, s.views, s.followers_at_capture,
            s.donnees_indisponibles, s.raw_response, p.post_id AS post_meta_id, pg.token_chiffre
       FROM metric_snapshots s
       JOIN posts p ON p.id = s.post_id
       JOIN pages pg ON pg.id = p.page_id
      WHERE (s.reach IS NULL OR s.views IS NULL)
        AND pg.statut = 'actif'
        AND pg.facebook_page_id IS NOT NULL
        AND pg.token_chiffre IS NOT NULL
        AND lower(pg.code) <> 'btc'
        AND COALESCE((s.raw_response->>'tentatives_insights')::int, 0) < $1
      ORDER BY s.captured_at DESC
      LIMIT $2`,
    [TENTATIVES_MAX_INSIGHTS, limite],
  );

  let examinees = 0;
  let completees = 0;
  let interrompue = false;
  for (const ligne of rows) {
    const lu = await lire(ligne.post_meta_id, dechiffrer(ligne.token_chiffre));
    if (lu.transitoire) {
      // Motif déjà nettoyé (jamais de jeton). Les publications restantes seront relues à la passe suivante.
      console.warn(JSON.stringify({ etape: 'insights', transitoire: true, motif: lu.erreurs[0]?.motif ?? null, examinees }));
      interrompue = true;
      break;
    }
    examinees++;
    const maj = fusionnerInsights(ligne, lu, maintenant);
    await db().query(
      `UPDATE metric_snapshots
          SET reach = $2, views = $3, engagement_rate = $4, denominateur_type = $5,
              donnees_indisponibles = $6,
              raw_response = COALESCE(raw_response, '{}'::jsonb) || $7::jsonb
        WHERE id = $1`,
      [ligne.id, maj.reach, maj.views, maj.engagementRate, maj.denominateurType,
        maj.donneesIndisponibles, JSON.stringify(maj.raw)],
    );
    if (maj.complete) completees++;
    await new Promise((resolve) => setTimeout(resolve, DELAI_ENTRE_APPELS_MS));
  }
  return { examinees, completees, interrompue_par_meta: interrompue };
}
