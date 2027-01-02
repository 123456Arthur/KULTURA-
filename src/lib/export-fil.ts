// Processus de calcul du classeur Excel. Il tourne à part du serveur, avec sa propre limite de mémoire :
// si un export devenait trop gros, seul ce processus s'arrête (le serveur répond une erreur claire, il ne redémarre
// pas), et toute sa mémoire est rendue dès la fin du calcul.
import { chargerDonneesExport, type PeriodeExport } from './export-donnees';
import { construireClasseurPilotage } from './export-classeur';
import { donneesCapExport } from '../api/objectifs';
import { fermer } from './db';

/** Envoie la réponse au serveur et attend qu'elle soit partie avant de se déconnecter. */
function repondre(message: unknown): Promise<void> {
  return new Promise((fin) => {
    if (!process.send) return fin();
    process.send(message, undefined, {}, () => fin());
  });
}

process.once('message', async (periode: PeriodeExport) => {
  let reponse: unknown;
  try {
    const donnees = await chargerDonneesExport(periode);
    const cap = await donneesCapExport(periode.page ?? undefined);
    const tampon = await construireClasseurPilotage({ ...donnees, ...cap });
    reponse = { ok: true, octets: new Uint8Array(tampon.buffer, tampon.byteOffset, tampon.byteLength) };
  } catch (e) {
    reponse = { ok: false, erreur: e instanceof Error ? e.message : String(e) };
  }
  await fermer().catch(() => undefined);
  await repondre(reponse);
  process.disconnect?.();
});
