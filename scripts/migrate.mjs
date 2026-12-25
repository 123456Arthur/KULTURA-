// Relais de compatibilité : l'ancienne commande de démarrage (node scripts/migrate.mjs) reste valable.
// Elle lance exactement scripts/preparer-base.ts, comme la commande actuelle.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const resultat = spawnSync(process.execPath, ['--import', 'tsx', join(racine, 'scripts', 'preparer-base.ts')], {
  cwd: racine,
  stdio: 'inherit',
});
process.exit(resultat.status ?? 1);
