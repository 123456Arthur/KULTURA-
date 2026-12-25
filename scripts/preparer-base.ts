// Prépare la base au démarrage : migrations, puis copie unique vers la nouvelle base si NOUVELLE_BASE_URL est renseignée.
// Lancé à chaque déploiement sur Render (voir render.yaml). En cas d'erreur, le déploiement échoue
// et l'ancienne version reste en ligne : rien n'est basculé à moitié.
//   npx tsx scripts/preparer-base.ts
import { preparerBase } from '../src/lib/bascule-base';

try {
  await preparerBase();
  process.exit(0);
} catch (err) {
  console.error(`Préparation de la base impossible : ${(err as Error).message}`);
  process.exit(1);
}
