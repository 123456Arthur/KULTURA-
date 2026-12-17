# Pilotage des réseaux : 7 pages Facebook

Application de suivi et de pilotage pour 7 pages Facebook, traitées à égalité.
**BTC est exclue** : jamais collectée, affichée, comptée ni proposée dans les filtres (contrainte en base, liste d'exclusion dans le code, tests).

Pages suivies : Tetik’asako, Fanilon’ny Mpandraharaha, Leadership Training Institute, Tanàna Art Gallery, Tsidika, Tatitra, Natiora Kely.

---

## 1. Architecture

Une seule application web : le site et l'API partagent la même adresse, ce qui permet la connexion par cookie.

| Composant | Rôle | Hébergement |
|---|---|---|
| Application (API Fastify + site React) | Connexion, rôles, tableaux de bord, exports. Sert aussi le site | Render, plan gratuit (`render.yaml`) |
| Base PostgreSQL | Données, file de tâches, journal | Render Postgres, plan gratuit (expire après 30 jours) |
| Planificateur | Déclenche une passe de collecte toutes les 30 minutes | GitHub Actions (`.github/workflows/collecte.yml`), gratuit sur dépôt public |

Les offres gratuites changent : vérifier les limites au moment du déploiement.

### Règle centrale

1. Chaque publication est enregistrée dès sa détection (`posts`), avec `capture_due_at = published_at + 36 h`.
2. Aucune métrique n'est lue avant cette échéance (garde-fou dans le worker).
3. À l'échéance, les métriques sont collectées **une seule fois** : contrainte unique `(post_id, type_capture)` et clé d'idempotence `capture:<id>:J+36h`.
4. En cas d'erreur API : réessai à 15 min, 1 h, 6 h, puis 24 h, puis échec définitif et alerte.
5. Une valeur absente reste `NULL` et s'affiche « Donnée indisponible ». Elle n'est jamais remplacée par 0.
6. Les dates sont stockées en UTC et affichées dans `Indian/Antananarivo`.

---

## 2. Structure du projet

```
migrations/          001_init.sql (schéma), 002_urls_pages.sql (URL des pages)
scripts/             migrate.mjs (migrations), creer-admin.mjs (premier administrateur)
src/config/          périmètre des 7 pages et exclusion de BTC
src/lib/             règles de capture (36 h, backoff), calculs, chiffrement, exports
src/worker/          connecteur Meta, passe de collecte (passe.ts), worker continu (index.ts), tick, résolution des identifiants
src/api/             serveur (server.ts : routes et site), démarrage (demarrer.ts), authentification
tests/               tests des règles critiques, de l'authentification et du serveur
web/                 frontend React (tableau de bord, pages, publications, classement, alertes, idées, concurrents, réglages)
.github/workflows/   planificateur : passe de collecte toutes les 30 minutes
render.yaml          déploiement Render (base de données et application)
```

---

## 3. Mise en route (locale)

```bash
cp .env.example .env            # puis remplir les valeurs (DATABASE_URL, secrets)
npm install
npm test                        # tests des règles critiques, de la sécurité et du serveur
npm run migrate                 # applique les migrations (nécessite DATABASE_URL)
ADMIN_EMAIL=toi@exemple.com ADMIN_NOM="Arthur" ADMIN_MOT_DE_PASSE="au-moins-12-caracteres" \
  node scripts/creer-admin.mjs
npm --prefix web install
npm --prefix web run build      # produit web/dist, servi par l'API
npm run api                     # application (API + site) sur http://localhost:3000
```

Pour travailler sur le frontend avec rechargement automatique : `npm --prefix web run dev` (port 5173, redirige `/api` vers le port 3000).

Passe de collecte manuelle : `npx tsx src/worker/tick.ts` (nécessite `DATABASE_URL`).

Générer un secret (Render le fait automatiquement en production) :

```bash
openssl rand -hex 32
```

---

## 4. Variables d'environnement

| Variable | Obligatoire | Description |
|---|---|---|
| `DATABASE_URL` | Oui | Connexion PostgreSQL (URL interne sur Render) |
| `DATABASE_SSL` | Non | `false` sur l'URL interne Render et en local. `true` si la base impose un TLS vérifié |
| `TOKEN_ENCRYPTION_KEY` | Oui | Chaîne secrète d'au moins 32 caractères, générée par Render. Ne jamais la perdre : les tokens Meta chiffrés deviendraient illisibles |
| `SESSION_SECRET` | Oui | 32 caractères minimum, généré par Render |
| `CRON_SECRET` | Oui pour la collecte | 32 caractères minimum, généré par Render. Le même secret doit être saisi dans GitHub (section 5) |
| `ADMIN_EMAIL`, `ADMIN_NOM`, `ADMIN_MOT_DE_PASSE` | Au premier démarrage | Crée l'administrateur s'il n'en existe aucun. Mot de passe : 12 caractères minimum |
| `SESSION_HEURES` | Non | Durée de session (12 par défaut) |
| `META_GRAPH_VERSION` | Non | Version de l'API Graph (`v21.0` par défaut). À vérifier, Meta la change régulièrement |
| `APP_TIMEZONE` | Non | `Indian/Antananarivo` |
| `PORT` | Non | Port de l'application (3000 par défaut) |

Les tokens Meta ne sont jamais dans le code, jamais renvoyés par l'API et jamais chargés dans le frontend. Ils sont saisis une fois et stockés chiffrés.

---

## 5. Déploiement

Dépôt GitHub : `123456Arthur/KULTURA-` (public, branche `main`). Render lit `render.yaml`, et GitHub Actions déclenche la collecte.

Mise en place (une seule fois) :

1. **Render** : New → Blueprint → choisir le dépôt. Render crée la base `pilotage-db` et l'application `pilotage-reseaux`.
2. **Render** : ouvrir l'application → Environment → renseigner `ADMIN_EMAIL`, `ADMIN_NOM` et `ADMIN_MOT_DE_PASSE`. Le premier déploiement crée l'administrateur.
3. **Render** : copier la valeur de `CRON_SECRET` (Environment).
4. **GitHub** : Settings → Secrets and variables → Actions → New repository secret. Nom : `CRON_SECRET`. Valeur : celle copiée à l'étape 3.
5. Facultatif : si l'adresse de l'application n'est pas `https://pilotage-reseaux.onrender.com`, créer la variable `APP_URL` (même écran, onglet Variables).
6. Ouvrir l'adresse de l'application et se connecter.

Tant que `CRON_SECRET` n'est pas saisi dans GitHub, la passe est ignorée sans erreur.

Si GitHub Pages était actif sur ce dépôt, le désactiver : Settings → Pages → Source : None.

Limites des offres gratuites (à vérifier avant mise en service) :

- La base gratuite Render expire après 30 jours sans mise à niveau. Il faut la passer en payant, ou la recréer et ressaisir les données. C'est le point le plus important à décider.
- L'application gratuite se met en veille après 15 minutes sans trafic. La passe de collecte (toutes les 30 minutes) la réveille. Le premier chargement peut prendre environ 30 secondes.
- Sur un dépôt public, GitHub suspend les workflows planifiés après 60 jours sans activité du dépôt. Un commit suffit à les relancer.

## 6. Identifiants des pages

- Les pages dont l'URL contient `profile.php?id=` ont leur identifiant numérique renseigné (migration 002).
- Les pages Tsidika (`gazetytsidika`) et Fanilon (`FaniloMpandraharaha`) n'ont que leur nom d'utilisateur. Leur identifiant est **À compléter** tant qu'il n'est pas résolu.
- Résolution : `npx tsx src/worker/resoudre.ts`. Elle nécessite le token de la page. Elle ne fonctionne donc qu'une fois l'accès obtenu.

---

## 7. Accès aux pages : état actuel

| Page | Accès | Collecte |
|---|---|---|
| Natiora Kely | Disponible (statut `actif`) | Démarre dès que le token est saisi |
| Les 6 autres | En attente | Aucune collecte tant que `statut` n'est pas `actif` et le token saisi |

Pour activer une page : obtenir le token de la page, le saisir (administrateur), passer le statut à `actif`. La passe suivante la prend en charge.

---

## 8. Règles de calcul (résumé)

- **Taux d'engagement** = (likes + commentaires + partages) / portée. Si la portée manque : / abonnés de la page. Le type de dénominateur est affiché à côté du taux.
- **Progression** = abonnés actuels / cible × 100. La barre est plafonnée à 100 %, la valeur réelle reste affichée.
- **Statut** : écart entre progression réelle et progression attendue (linéaire entre le début et la fin de l'objectif). ±5 points. Sans dates d'objectif : « À compléter ».
- **Score /100** : progression (30), engagement relatif (25), portée relative (20), croissance des abonnés (15), régularité (10). Une composante sans donnée n'est pas comptée comme zéro : le score est marqué « partiel ».

---

## 9. Alertes automatiques

Collecte échouée définitivement, erreur de permission (401/403), capture en retard, nouvelle tentative, métrique indisponible, baisse d'engagement, baisse d'abonnés, publication forte, page silencieuse. Les seuils marqués « proposé » sont à valider.

---

## 10. Limites connues

- Les noms de métriques Meta évoluent : une métrique non renvoyée devient « Donnée indisponible ». Il faut vérifier la liste à chaque changement de version.
- L'accès aux données de pages pour une application en production peut nécessiter une revue par Meta. À vérifier avant la mise en production.
- La passe tourne toutes les 30 minutes : une capture a lieu au plus tard environ 30 à 45 minutes après l'échéance des 36 h. Une capture à la minute près demande un worker permanent (payant).
- Le score du tableau de bord global utilise aujourd'hui 3 composantes (progression, engagement, portée). La croissance des abonnés et la régularité ne sont pas encore calculées.
- Les seuils d'alerte et les règles de score sont des propositions à valider.
- Les exports PDF ne sont pas encore implémentés : seul l'export CSV des publications l'est.

---

## 11. Vérifications effectuées

- Tests : 42 tests passent (règle des 36 h, unicité de capture, backoff, exclusion de BTC, données manquantes, calculs, authentification, chiffrement, exports, en-têtes de sécurité, passe protégée par secret, site servi par l'API).
- Test de bout en bout en local, sur PostgreSQL 16 jetable : migrations, création de l'administrateur sans doublon, site et API sur une même adresse, passe de collecte protégée, connexion, données (7 pages, BTC absente, accès refusé sans session). 23 contrôles passés.
- Vérification de types du backend et build du frontend : sans erreur.
