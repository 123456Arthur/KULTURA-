// Actualisation automatique : chaque passe remesure les publications dont le délai est écoulé.
// Budgetée (plafond horaire partagé avec les actualisations manuelles), espacée d’une courte pause, et arrêtée
// dès que Meta répond par une erreur passagère. Une erreur de jeton ou de droits ne bloque que sa propre page.
import { db } from '../lib/db';
import { dechiffrer } from '../lib/secrets';
import { tauxEngagement } from '../lib/calculs';
import { budgetActualisation, choisirAActualiser, type CandidatActualisation } from '../lib/actualisation';
import { enregistrerMesure } from '../lib/mesures';
import { lireMetriquesPost, MetaApiError, type MetriquesPost } from './meta';

/**
 * Publications actualisées au plus par passe, et au plus par heure (manuel compris). Réglables par variable d’environnement.
 * Dimensionné pour 7 pages (environ 70 publications par jour) : le calendrier de remesure en demande environ
 * 3 000 à 3 500 par jour. Avec une passe toutes les 30 minutes, 150 par passe en couvrent plus du double.
 * Une limite ou une panne de Meta arrête la passe (erreur passagère) : la suivante reprend.
 */
export const LIMITE_PAR_PASSE = Number(process.env.ACTUALISATION_PAR_PASSE) || 150;
export const PLAFOND_PAR_HEURE = Number(process.env.ACTUALISATION_PAR_HEURE) || 500;
const PAUSE_ENTRE_APPELS_MS = 300;

export interface BilanActualisation {
  choisies: number;
  mesurees: number;
  echecs: number;
  arret: string | null;
}

export interface OptionsActualisation {
  maintenant?: Date;
  limite?: number;
  plafondParHeure?: number;
  /** Heure limite (millisecondes) : la boucle s’arrête là, pour ne jamais dépasser le budget de la passe. */
  echeance?: number;
  /** Restreint aux pages données (tests, ou reprise d’une seule page). */
  pagesCibles?: string[];
  lire?: (postId: string, token: string, pageId: string) => Promise<MetriquesPost>;
}

interface LignePublication {
  id: string;
  post_id: string;
  published_at: Date;
  facebook_page_id: string;
  token_chiffre: Buffer;
  derniere_mesure_le: Date | null;
}

/** Message d’erreur sans jeton : aucun jeton ne doit jamais atteindre les journaux. */
export function motifSur(err: unknown): string {
  const texte = err instanceof Error ? err.message : String(err);
  return texte
    .replace(/EAA[A-Za-z0-9]+/g, '[jeton masqué]')
    .replace(/access_token=[^&\s]+/gi, 'access_token=[masqué]')
    .slice(0, 200);
}

export async function actualiserPublications(options: OptionsActualisation = {}): Promise<BilanActualisation> {
  const maintenant = options.maintenant ?? new Date();
  const lire = options.lire ?? lireMetriquesPost;

  // Seules les publications dont la page est active, reliée à Meta et hors BTC sont concernées.
  const { rows } = await db().query<LignePublication>(
    `SELECT p.id, p.post_id, p.published_at, pg.facebook_page_id, pg.token_chiffre,
            (SELECT max(mp.mesure_le) FROM mesures_publication mp WHERE mp.post_id = p.id) AS derniere_mesure_le
       FROM posts p
       JOIN pages pg ON pg.id = p.page_id
      WHERE pg.statut = 'actif'
        AND pg.facebook_page_id IS NOT NULL
        AND pg.token_chiffre IS NOT NULL
        AND lower(pg.code) <> 'btc'
        AND ($1::uuid[] IS NULL OR pg.id = ANY($1::uuid[]))`,
    [options.pagesCibles ?? null],
  );
  const parId = new Map(rows.map((r) => [r.id, r]));
  const candidats: CandidatActualisation[] = rows.map((r) => ({
    id: r.id,
    publieLe: new Date(r.published_at),
    derniereMesureLe: r.derniere_mesure_le ? new Date(r.derniere_mesure_le) : null,
  }));

  // Plafond horaire : les actualisations automatiques et manuelles partagent le même budget d’appels à Meta.
  const { rows: recentes } = await db().query<{ n: number }>(
    `SELECT count(*)::int AS n FROM mesures_publication
      WHERE origine IN ('actualisation', 'manuelle')
        AND mesure_le > $1::timestamptz - interval '1 hour'`,
    [maintenant.toISOString()],
  );
  const budget = budgetActualisation(
    recentes[0]?.n ?? 0,
    options.plafondParHeure ?? PLAFOND_PAR_HEURE,
    options.limite ?? LIMITE_PAR_PASSE,
  );
  const choisies = choisirAActualiser(candidats, maintenant, budget);

  const bilan: BilanActualisation = { choisies: choisies.length, mesurees: 0, echecs: 0, arret: null };
  const pagesEnEchec = new Set<string>();

  for (const id of choisies) {
    if (options.echeance !== undefined && Date.now() >= options.echeance) {
      bilan.arret = 'Temps de la passe écoulé : la suite à la prochaine passe';
      break;
    }
    const ligne = parId.get(id);
    if (!ligne || pagesEnEchec.has(ligne.facebook_page_id)) continue;

    let token: string;
    try {
      token = dechiffrer(ligne.token_chiffre);
    } catch (err) {
      // Jeton illisible : le problème tient à la page, pas à Meta. Les autres pages continuent.
      bilan.echecs++;
      pagesEnEchec.add(ligne.facebook_page_id);
      console.error(JSON.stringify({ etape: 'actualisation', publication: id, erreur: motifSur(err) }));
      continue;
    }

    try {
      const m = await lire(ligne.post_id, token, ligne.facebook_page_id);
      const eng = tauxEngagement(m, m.reach, m.followersAtCapture);
      await enregistrerMesure(
        { id: ligne.id, publieLe: new Date(ligne.published_at) },
        {
          likes: m.likes,
          comments: m.comments,
          shares: m.shares,
          views: m.views,
          reach: m.reach,
          followersAtCapture: m.followersAtCapture,
          engagementRate: eng.engagementRate,
          denominateurType: eng.denominateurType,
          donneesIndisponibles: m.donneesIndisponibles,
        },
        'actualisation',
        new Date(),
      );
      bilan.mesurees++;
    } catch (err) {
      bilan.echecs++;
      console.error(JSON.stringify({ etape: 'actualisation', publication: id, erreur: motifSur(err) }));
      if (err instanceof MetaApiError && err.permanent) {
        // Jeton expiré ou droits retirés : inutile d’insister sur cette page pendant cette passe.
        pagesEnEchec.add(ligne.facebook_page_id);
      } else {
        // Erreur passagère (réseau, Meta indisponible) : la passe s’arrête, la suivante reprendra.
        bilan.arret = 'Meta ne répond pas : actualisation interrompue pour cette passe';
        break;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, PAUSE_ENTRE_APPELS_MS));
  }
  return bilan;
}
