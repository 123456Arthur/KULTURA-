// Une passe de collecte : identifiants, publications, abonnés (au plus toutes les 6 h), puis le travail en retard
// (photos, mesures, portées) enchaîné pendant au plus 11 minutes.
// Déclenchée par le planificateur via l'API, ou en ligne de commande (tick). Les jobs restent en base :
// une passe en retard ou interrompue ne fait perdre aucune capture.
import { db } from '../lib/db';
import { detecterPublications, snapshotAbonnes, traiterJusquaVide } from './index';
import { corrigerIdentifiantsDepuisJetons, resoudreIdentifiantsManquants } from './resoudre';
import { archiverAnciennesPhotos, cacherPhotos, recompresserPhotosStockees, type ResultatMedias } from './medias';
import { marquerPasseReussie } from '../lib/sante';
import { synchroniserAlertes } from '../lib/alertes';
import { reprendreInsightsManquants } from './insights';
import { actualiserPublications } from './actualisation';
import { vidangerPhotos, vidangerReprises } from './drainage';
import { completerHistoriqueAbonnes } from './historique-abonnes';
import { genererIdeesAutomatiques } from '../lib/idees-auto';
import { fixerProgrammesDeLaSemaine } from '../api/objectifs';

const SIX_HEURES_MS = 6 * 60 * 60 * 1000;
/**
 * Durée maximale d'une passe. Le service gratuit se met en veille après 15 minutes sans appel entrant :
 * une passe reste sous ce seuil, et la suivante reprend exactement là où la précédente s'est arrêtée.
 */
export const BUDGET_PASSE_MS = 11 * 60 * 1000;
/** Temps réservé aux photos ; les captures prennent ensuite le reste, sauf la dernière minute. */
const DUREE_PHOTOS_MS = 4 * 60 * 1000;
const RESERVE_FIN_MS = 60 * 1000;
const DUREE_COMPRESSION_MS = 90 * 1000;
const DUREE_ARCHIVE_MS = 60 * 1000;
const DUREE_ACTUALISATION_MS = 4 * 60 * 1000;

export interface ResultatPasse {
  terminee_a: string;
  duree_ms: number;
  abonnes_mis_a_jour: boolean;
  identifiants: string[];
  photos: ResultatMedias | null;
}

/** Chaque étape est isolée : une erreur sur une étape n'empêche pas les suivantes. */
async function essayer<T>(nom: string, etape: () => Promise<T>): Promise<T | undefined> {
  try {
    return await etape();
  } catch (err) {
    console.error(JSON.stringify({ etape: nom, erreur: String(err) }));
    return undefined;
  }
}

export async function passeDeCollecte(): Promise<ResultatPasse> {
  const debut = Date.now();
  const fin = debut + BUDGET_PASSE_MS;
  // Identifiants : d'abord ceux à trouver, puis vérification de chaque identifiant enregistré contre son jeton.
  const identifiants = [
    ...((await essayer('identifiants', resoudreIdentifiantsManquants)) ?? []),
    ...((await essayer('corrections', corrigerIdentifiantsDepuisJetons)) ?? []),
  ];
  // Lire les publications est le premier appel réel à Meta. La passe n'est réussie que si au moins une page a été lue :
  // si toutes échouent (jeton expiré, page inaccessible), elle n'est pas comptée comme réussie et l'alerte de retard se déclenche.
  const publicationsLues = await essayer('publications', async () => {
    const bilan = await detecterPublications();
    if (bilan.pagesLues === 0) throw new Error(`Aucune page lue (${bilan.pagesEnEchec} en échec)`);
    return true as const;
  });

  // Abonnés : au plus une fois toutes les 6 h, quelle que soit l'heure de passage.
  const { rows } = await db().query<{ dernier: Date | null }>(
    `SELECT max(captured_at) AS dernier FROM page_follower_snapshots`,
  );
  const dernier = rows[0]?.dernier ? new Date(rows[0].dernier).getTime() : 0;
  const abonnesMisAJour = Date.now() - dernier >= SIX_HEURES_MS;
  if (abonnesMisAJour) await essayer('abonnes', snapshotAbonnes);
  // Historique des abonnés depuis le 1er novembre : seulement pour les pages qui n'en ont pas encore.
  await essayer('historique-abonnes', () => completerHistoriqueAbonnes());

  // Travail en retard : photos, puis mesures, puis portées. Chaque étape enchaîne ses lots jusqu'à épuisement
  // ou jusqu'à son échéance, au lieu d'un seul petit lot par passe.
  const photos = (await essayer('photos', () => vidangerPhotos(Math.min(debut + DUREE_PHOTOS_MS, fin), () => cacherPhotos()))) ?? null;
  const captures = await essayer('captures', () => traiterJusquaVide(Math.max(0, fin - RESERVE_FIN_MS - Date.now())));
  // Photos stockées avant la compression : après les mesures, au plus 90 secondes par passe.
  const compression = await essayer('compression', () => recompresserPhotosStockees(Math.min(Date.now() + DUREE_COMPRESSION_MS, fin - RESERVE_FIN_MS)));
  // Photos de plus de 6 mois : vignette d'archive, au plus 60 secondes par passe.
  const archive = await essayer('archive', () => archiverAnciennesPhotos(Math.min(Date.now() + DUREE_ARCHIVE_MS, fin - RESERVE_FIN_MS)));
  // Portées et vues absentes des captures faites avant la correction : reprises jusqu'à l'échéance.
  const reprises = await essayer('insights', () => vidangerReprises(fin, () => reprendreInsightsManquants()));
  // Mesures des publications dont le délai est écoulé : budgetées par heure, voir worker/actualisation.ts.
  // Au plus 4 minutes par passe, sans dépasser la fin de la passe.
  const actualisation = await essayer('actualisation', () =>
    actualiserPublications({ echeance: Math.min(Date.now() + DUREE_ACTUALISATION_MS, fin) }));
  if (publicationsLues) await essayer('sante', () => marquerPasseReussie(new Date()));
  // Alertes recalculées à chaque passe : elles restent à jour même si personne n’ouvre l’application.
  // L’agent d’idées propose les idées des publications percées, puis les alertes sont mises à jour.
  await essayer('idees-auto', () => genererIdeesAutomatiques(new Date()));
  await essayer('alertes', () => synchroniserAlertes(new Date()));
  // Le programme de la semaine est fixé dès la première passe du lundi, avec les derniers chiffres.
  const programmes = await essayer('programmes', () => fixerProgrammesDeLaSemaine());
  console.log(
    JSON.stringify({
      etape: 'passe',
      duree_s: Math.round((Date.now() - debut) / 1000),
      photos,
      compression: compression ?? null,
      archive: archive ?? null,
      actualisation: actualisation ?? null,
      captures: captures ?? 0,
      reprises: reprises ?? null,
      programmes: programmes ?? null,
    }),
  );

  return {
    terminee_a: new Date().toISOString(),
    duree_ms: Date.now() - debut,
    abonnes_mis_a_jour: abonnesMisAJour,
    identifiants,
    photos,
  };
}
