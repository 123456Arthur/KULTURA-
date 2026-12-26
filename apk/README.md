# Application Android : Pilotage Réseaux

L'application est une enveloppe qui ouvre le site https://pilotage-reseaux-81vv.onrender.com.
Les données restent sur le site : il faut une connexion internet et son compte administrateur.

## Télécharger et installer

Lien permanent : https://github.com/123456Arthur/KULTURA-/releases/download/apk-latest/pilotage-reseaux.apk

1. Ouvrir le lien sur le téléphone et télécharger le fichier.
2. Ouvrir le fichier téléchargé et autoriser l'installation depuis cette source si Android le demande.
3. Ouvrir « Pilotage Réseaux » et se connecter.

## Mises à jour

- Les mises à jour du site apparaissent automatiquement dans l'application : aucune recompilation n'est nécessaire.
- Une nouvelle APK n'est nécessaire que si l'enveloppe change (nom, icône, autorisations).
- Chaque compilation utilise une clé de signature créée sur les serveurs GitHub. Il faut donc désinstaller l'ancienne version avant d'installer une nouvelle APK.

## Compilation

Automatique : GitHub Actions (fichier `.github/workflows/apk.yml`) compile l'APK à chaque modification de ce dossier.
Manuelle : onglet Actions du dépôt, puis « APK Android », puis « Run workflow ».
