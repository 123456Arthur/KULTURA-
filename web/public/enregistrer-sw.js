// Enregistre le service worker. Fichier séparé : la politique de sécurité interdit les scripts en ligne.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
