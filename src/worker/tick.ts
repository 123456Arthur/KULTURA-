// Mode « tick » en ligne de commande : une passe puis arrêt. Utile en local ou pour un test manuel.
// En production, la passe est déclenchée par l'API (voir .github/workflows/collecte.yml).
import { fermer } from '../lib/db';
import { passeDeCollecte } from './passe';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    // Secrets pas encore saisis : passe ignorée sans erreur.
    console.log(JSON.stringify({ t: new Date().toISOString(), msg: 'DATABASE_URL absent : passe ignorée' }));
    return;
  }
  const resultat = await passeDeCollecte();
  console.log(JSON.stringify({ t: new Date().toISOString(), msg: 'passe terminée', ...resultat }));
  await fermer();
}

main().catch(async (err) => {
  console.error(JSON.stringify({ t: new Date().toISOString(), msg: 'échec de la passe', erreur: String(err) }));
  await fermer();
  process.exit(1);
});
