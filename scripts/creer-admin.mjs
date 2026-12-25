// Relais de compatibilité : l'ancienne commande de démarrage (node scripts/creer-admin.mjs --si-absent) reste valable.
// Elle lance exactement scripts/creer-admin.ts avec les mêmes arguments.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const resultat = spawnSync(
  process.execPath,
  ['--import', 'tsx', join(racine, 'scripts', 'creer-admin.ts'), ...process.argv.slice(2)],
  { cwd: racine, stdio: 'inherit' },
);
process.exit(resultat.status ?? 1);
