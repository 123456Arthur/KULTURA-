// Une passe de collecte : identifiants, publications, abonnés (au plus toutes les 6 h), photos, lot de captures.
// Déclenchée par le planificateur via l'API, ou en ligne de commande (tick). Les jobs restent en base :
// une passe en retard ou interrompue ne fait perdre aucune capture.
import { db } from '../lib/db';
import { detecterPublications, snapshotAbonnes, traiterJusquaVide } from './index';
import { corrigerIdentifiantsDepuisJetons, resoudreIdentifiantsManquants } from './resoudre';
import { cacherPhotos, type ResultatMedias } from './medias';
import { marquerPasseReussie } from '../lib/sante';
import { synchroniserAlertes } from '../lib/alertes';
import { reprendreInsightsManquants } from './insights';
import { actualiserPublications } from './actualisation';

const SIX_HEURES_MS = 6 * 60 * 60 * 1000;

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

  const photos = (await essayer('photos', cacherPhotos)) ?? null;
  await essayer('captures', () => traiterJusquaVide(150 * 1000));
  // Portées et vues absentes des captures faites avant la correction : un petit lot relu à chaque passe.
  await essayer('insights', () => reprendreInsightsManquants());
  // Mesures des publications dont le délai est écoulé : budgetées par heure, voir worker/actualisation.ts.
  await essayer('actualisation', () => actualiserPublications());
  if (publicationsLues) await essayer('sante', () => marquerPasseReussie(new Date()));
  // Alertes recalculées à chaque passe : elles restent à jour même si personne n’ouvre l’application.
  await essayer('alertes', () => synchroniserAlertes(new Date()));

  return {
    terminee_a: new Date().toISOString(),
    duree_ms: Date.now() - debut,
    abonnes_mis_a_jour: abonnesMisAJour,
    identifiants,
    photos,
  };
}
