// Service worker : l’application reste ouvrable hors connexion, sans jamais garder de données.
// Règles : l’API (/api/) n’est jamais mise en cache, ni les données ni les photos protégées.
// L’interface est demandée au réseau d’abord ; le cache ne sert qu’en secours.
const VERSION = 'pilotage-v1';
const COQUILLE = ['/', '/logo-pilotage.png', '/icone-pilotage.png', '/icone-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(COQUILLE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((cle) => cle !== VERSION).map((cle) => caches.delete(cle))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const requete = event.request;
  if (requete.method !== 'GET') return;
  const url = new URL(requete.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(requete)
      .then((reponse) => {
        if (reponse.ok && reponse.type === 'basic') {
          const copie = reponse.clone();
          caches.open(VERSION).then((cache) => cache.put(requete, copie));
        }
        return reponse;
      })
      .catch(() => caches.match(requete).then((trouvee) => trouvee || caches.match('/'))),
  );
});
