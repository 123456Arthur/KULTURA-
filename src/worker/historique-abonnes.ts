// Historique des abonnés : Meta donne le nombre d'abonnés de chaque page jour par jour depuis le 1er novembre.
// Une page qui n'a encore aucun relevé antérieur à décembre reçoit ces valeurs ; les passes suivantes l'ignorent.
import { db } from '../lib/db';
import { dechiffrer } from '../lib/secrets';
import { lireAbonnesParJour } from './meta';

const DEBUT_HISTORIQUE = new Date('2026-11-01T00:00:00Z');
const DEBUT_RELEVES_COURANTS = '2026-12-01T00:00:00Z';

export interface BilanHistoriqueAbonnes {
  pages: number;
  releves: number;
  erreurs: number;
}

export async function completerHistoriqueAbonnes(maintenant: Date = new Date()): Promise<BilanHistoriqueAbonnes> {
  const bilan: BilanHistoriqueAbonnes = { pages: 0, releves: 0, erreurs: 0 };
  const { rows: pages } = await db().query<{ id: string; code: string; facebook_page_id: string; token_chiffre: Buffer }>(
    `SELECT pg.id, pg.code, pg.facebook_page_id, pg.token_chiffre
       FROM pages pg
      WHERE pg.statut = 'actif'
        AND pg.facebook_page_id IS NOT NULL
        AND pg.token_chiffre IS NOT NULL
        AND lower(pg.code) <> 'btc'
        AND NOT EXISTS (
          SELECT 1 FROM page_follower_snapshots f
           WHERE f.page_id = pg.id AND f.captured_at < $1
        )`,
    [DEBUT_RELEVES_COURANTS],
  );

  for (const page of pages) {
    try {
      const releves = await lireAbonnesParJour(
        page.facebook_page_id,
        dechiffrer(page.token_chiffre),
        DEBUT_HISTORIQUE,
        maintenant,
      );
      for (const releve of releves) {
        await db().query(
          `INSERT INTO page_follower_snapshots (page_id, followers, captured_at)
           SELECT $1, $2, $3
            WHERE NOT EXISTS (
              SELECT 1 FROM page_follower_snapshots WHERE page_id = $1 AND captured_at = $3
            )`,
          [page.id, releve.valeur, releve.date],
        );
      }
      bilan.pages++;
      bilan.releves += releves.length;
    } catch (err) {
      bilan.erreurs++;
      const message = String(err);
      console.error(JSON.stringify({ etape: 'historique-abonnes', page: page.code, erreur: message }));
      // Si Meta refuse le nom de la métrique, il la refusera pour chaque page : on arrête la passe ici, sans répéter l'erreur.
      if (message.includes('valid insights metric')) break;
    }
  }
  return bilan;
}
