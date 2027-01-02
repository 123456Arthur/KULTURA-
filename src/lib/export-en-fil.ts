// Lance le calcul du classeur Excel dans un processus à part, avec une limite de mémoire.
// Mesure du 2 janvier 2027 (4 519 publications, 7 066 relevés) : 543 Mo dans le serveur, au-delà des 512 Mo
// du serveur gratuit (Render le redémarrait). Dans un processus à part limité à 128 Mo de tas : environ 250 Mo,
// rendus au système dès la fin ; le serveur, lui, reste vers 110 à 140 Mo.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { PeriodeExport } from './export-donnees';

export const LIMITE_MEMOIRE_EXPORT_MO = 128;
const DUREE_MAX_MS = 3 * 60_000;

export class ExportTropLourd extends Error {}

export function construireClasseurDansUnFil(periode: PeriodeExport): Promise<Buffer> {
  const fichier = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './export-fil.ts' : './export-fil.js', import.meta.url));
  return new Promise((resolve, reject) => {
    const enfant = fork(fichier, [], {
      // Mêmes options de démarrage que le serveur (chargeur TypeScript), avec un tas limité.
      execArgv: [...process.execArgv.filter((a) => !a.startsWith('--max-old-space-size')), `--max-old-space-size=${LIMITE_MEMOIRE_EXPORT_MO}`, '--max-semi-space-size=4'],
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    let fini = false;
    const terminer = (erreur: Error | null, valeur?: Buffer) => {
      if (fini) return;
      fini = true;
      clearTimeout(minuterie);
      if (enfant.exitCode === null) enfant.kill();
      if (erreur) reject(erreur); else resolve(valeur as Buffer);
    };
    const minuterie = setTimeout(() => terminer(new ExportTropLourd('Le classeur a pris plus de 3 minutes à préparer.')), DUREE_MAX_MS);
    enfant.on('message', (m: { ok: true; octets: Uint8Array } | { ok: false; erreur: string }) => {
      if (m.ok) terminer(null, Buffer.from(m.octets.buffer, m.octets.byteOffset, m.octets.byteLength));
      else terminer(new Error(m.erreur));
    });
    enfant.on('error', (e) => terminer(e));
    enfant.on('exit', (code, signal) => {
      // Une sortie normale peut précéder de peu l'arrivée de la réponse : on lui laisse une seconde.
      // Sortie sans réponse : le plus souvent, la limite de mémoire atteinte (le processus s'arrête net).
      setTimeout(() => terminer(code === 0
        ? new Error('Le calcul du classeur s’est terminé sans réponse.')
        : new ExportTropLourd(`Le calcul du classeur s'est arrêté (${signal ?? `code ${code}`}) : mémoire prévue dépassée.`)), code === 0 ? 1000 : 0);
    });
    enfant.send(periode);
  });
}
