// Démarrage de l'application (API et site) : écoute le port, arrêt propre sur SIGTERM.
import { app } from './server';
import { fermer } from '../lib/db';

const port = Number(process.env.PORT ?? 3000);

app.listen({ port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});

process.on('SIGTERM', async () => {
  await app.close();
  await fermer();
  process.exit(0);
});
