# Pilotage des réseaux : 7 pages Facebook

Application de suivi et de pilotage pour 7 pages Facebook, traitées à égalité. Les comparaisons se font sur la progression vers l’objectif et sur le taux d’engagement, jamais sur les seuls chiffres bruts.

**BTC est exclue** : jamais collectée, affichée, comptée ni proposée dans les filtres. La contrainte est en base, l’exclusion est dans le code, et des tests la vérifient.

Pages suivies : Tetik’asako, Fanilon’ny Mpandraharaha, Leadership Training Institute, Tanàna Art Gallery, Tsidika, Tatitra, Natiora Kely.

Site : https://pilotage-reseaux-81vv.onrender.com

---

## 1. Fonctionnement

Une seule application : le site et l’API partagent la même adresse, ce qui permet la connexion par cookie.

| Composant | Rôle | Hébergement |
|---|---|---|
| Application (API et site React) | Connexion, rôles, tableaux de bord, exports Excel et CSV | Render, plan gratuit (`render.yaml`) |
| Base PostgreSQL | Données, file de tâches, journal | Render, plan gratuit : **expire le 17 janvier 2027** (section 6) |
| Planificateur | Lance une passe de collecte toutes les 30 minutes | GitHub Actions (`.github/workflows/collecte.yml`) |
| Sauvegarde | Copie complète de la base chaque dimanche | GitHub Actions (`.github/workflows/sauvegarde.yml`), dépôt privé requis |

Les offres gratuites changent : vérifier leurs limites à chaque déploiement.

### Règles de collecte

1. Chaque publication est enregistrée dès sa détection, avec une capture prévue 36 heures après sa publication.
2. Aucune métrique n’est lue avant cette échéance.
3. Les métriques sont collectées **une seule fois** par publication : contrainte unique en base et clé d’idempotence `capture:<publication>:J+36h`.
4. En cas d’erreur, la collecte est réessayée à intervalles croissants (à partir de 15 minutes), puis une alerte est créée. Une erreur 401 ou 403 (token ou droits invalides) n’est pas réessayée.
5. Une valeur absente reste vide dans la base et s’affiche « Donnée indisponible ». Elle n’est jamais remplacée par 0.
6. Les dates sont stockées en UTC et affichées à l’heure de Madagascar (`Indian/Antananarivo`).

---

## 2. Accès et sécurité

### Rôles

| Rôle | Ce qu’il peut faire |
|---|---|
| Lecteur | Consulte les tableaux de bord et les publications |
| Éditeur | Ajoute des idées, traite les alertes et ajoute des photos |
| Administrateur | Gère les accès Meta et les sauvegardes |
| Propriétaire | Un seul compte. Seul il peut ajouter des comptes, changer un rôle, désactiver un accès ou réinitialiser un mot de passe. Les autres administrateurs consultent la liste des comptes |

### Mot de passe et sessions

- Le mot de passe se change dans **Réglages > Mon compte** (l’ancien mot de passe est demandé). Un mot de passe temporaire oblige à le changer à la première connexion.
- Les mots de passe sont hachés (scrypt). Les sessions sont stockées en base, dans un cookie `__Host-session` en SameSite=Strict. Leur durée est de 12 heures par défaut (`SESSION_HEURES`).
- Les tokens Meta sont chiffrés (AES-256-GCM) avec `TOKEN_ENCRYPTION_KEY`. L’API ne les renvoie jamais et le navigateur ne les reçoit jamais.
- Les requêtes qui modifient des données vérifient l’origine, ce qui bloque les requêtes envoyées depuis un autre site.
- La passe de collecte n’accepte que le jeton OIDC de GitHub (dépôt et branche vérifiés) ou, en secours, `CRON_SECRET`.
- Le journal de sécurité, dans Réglages, trace les événements de connexion et de gestion des comptes.

---

## 3. Structure du projet

```
migrations/          001 à 009 : schéma, URL des pages, photos, expert, santé, sécurité des comptes, propriétaire
scripts/             preparer-base.ts (migrations et copie de la base), creer-admin.ts (premier administrateur),
                     importer-historique.mjs (import de l’historique), migrate.mjs et creer-admin.mjs (relais de compatibilité)
src/config/          périmètre des 7 pages, exclusion de BTC
src/lib/             règles de capture et d’alerte, calculs, exports Excel et CSV, sécurité, sauvegarde, base
src/worker/          passe de collecte (passe.ts), connecteur Meta (meta.ts), photos (medias.ts), tick et worker continu
src/api/             serveur et routes (server.ts), démarrage (demarrer.ts), authentification (auth.ts), comptes, protection
tests/               règles critiques, alertes, exports, authentification, sécurité, serveur, copie de la base
web/                 site React : tableau de bord, pages, publications, classement, alertes, idées, concurrents, réglages
.github/workflows/   collecte toutes les 30 minutes, sauvegarde hebdomadaire
render.yaml          déploiement Render (base de données et application)
```

---

## 4. Mise en route (locale)

```bash
cp .env.example .env              # puis renseigner DATABASE_URL et les secrets
npm install
npm test                          # tests des règles, de la sécurité et du serveur
npm run migrate                   # applique les migrations (DATABASE_URL requis)
ADMIN_EMAIL=... ADMIN_NOM=... ADMIN_MOT_DE_PASSE=... npx tsx scripts/creer-admin.ts
npm --prefix web install
npm --prefix web run build        # produit web/dist, servi par l’API
npm run api                       # application sur http://localhost:3000
```

Pour travailler sur le site avec rechargement automatique : `npm --prefix web run dev` (port 5173, qui redirige `/api` vers le port 3000).

Passe de collecte manuelle : `npx tsx src/worker/tick.ts` (DATABASE_URL requis).

Les tests d’intégration des comptes ne tournent que sur une base locale (adresse 127.0.0.1 ou localhost). Ils ne touchent jamais la production.

Générer un secret : `openssl rand -hex 32` (Render le fait automatiquement en production).

---

## 5. Variables d’environnement

| Variable | Obligatoire | Rôle |
|---|---|---|
| `DATABASE_URL` | Oui | Connexion PostgreSQL |
| `DATABASE_SSL` | Non | `true` si la base impose un TLS vérifié. Par défaut : `false` |
| `TOKEN_ENCRYPTION_KEY` | Oui | Chiffre les tokens Meta. Au moins 32 caractères. **Ne jamais la changer** : les tokens chiffrés deviendraient illisibles |
| `SESSION_SECRET` | Oui | Signe les sessions. Au moins 32 caractères |
| `SESSION_HEURES` | Non | Durée d’une session, entre 1 et 24 heures (12 par défaut) |
| `ADMIN_EMAIL`, `ADMIN_NOM`, `ADMIN_MOT_DE_PASSE` | Au premier démarrage | Crée le premier administrateur s’il n’en existe aucun. Mot de passe : 12 caractères minimum. Changer `ADMIN_MOT_DE_PASSE` ensuite ne modifie pas le mot de passe d’un compte existant : le mot de passe se change dans l’application |
| `REINITIALISER_PROPRIETAIRE` | Non, temporaire | Rétablit le propriétaire en cas de perte d’accès. **À supprimer après usage**, sinon le mot de passe est réinitialisé à chaque démarrage |
| `CRON_SECRET` | Non | Secret du planificateur externe (section 6) et secours de la passe. Au moins 32 caractères |
| `DEPOT_COLLECTE` | Non | Dépôt GitHub autorisé à lancer la passe. Par défaut : `123456Arthur/KULTURA-` |
| `BASE_EXPIRE_LE` | Non | Date d’expiration de la base (AAAA-MM-JJ). Crée une alerte « Base de données à migrer » 30 jours avant |
| `NOUVELLE_BASE_URL` | Non | Adresse de la nouvelle base, pour la migration (section 6). **Ne jamais la supprimer une fois renseignée** |
| `META_GRAPH_VERSION` | Non | Version de l’API Graph de Meta (`v26.0` par défaut). Meta la change régulièrement : à vérifier |
| `PORT` | Non | Port de l’application (3000 par défaut) |

Côté GitHub, la collecte n’exige aucun secret. Pour la sauvegarde, un seul secret est nécessaire : `DATABASE_URL_SAUVEGARDE` (section 6).

---

## 6. Déploiement et exploitation

Dépôt : `123456Arthur/KULTURA-`, branche `main`. Chaque envoi sur `main` redéploie l’application sur Render. Au démarrage, la commande prépare la base (migrations idempotentes), crée l’administrateur s’il n’existe pas, puis lance l’API. Si une étape échoue, le déploiement s’arrête et l’ancienne version reste en ligne.

### Mise en place (une seule fois)

1. Render : le Blueprint crée la base `pilotage-db` et l’application `pilotage-reseaux-81vv`.
2. Render, application, onglet Environment : renseigner `ADMIN_EMAIL`, `ADMIN_NOM` et `ADMIN_MOT_DE_PASSE` pour le premier démarrage. Changer ensuite le mot de passe dans l’application.
3. Dans l’application : Réglages > Pages et accès Meta, saisir le token de chaque page et son statut.

### Collecte automatique

- GitHub Actions lance `collecte-reseaux` toutes les 30 minutes. GitHub fournit un jeton OIDC signé, que l’application vérifie : aucun secret à copier.
- GitHub retarde souvent les passes planifiées. Pour une collecte régulière, un planificateur externe gratuit peut appeler `POST /api/internal/passe` toutes les 30 minutes avec l’en-tête `Authorization: Bearer <CRON_SECRET>`.
- Rattrapage de l’historique : Actions > collecte-reseaux > Run workflow > mode « rattrapage » (date de début au format AAAA-MM-JJ).
- `/api/sante` répond sans connexion et sert de contrôle de santé.

### Sauvegarde

- Le workflow `sauvegarde-base` copie la base chaque dimanche (pg_dump). Chaque copie reste 30 jours dans l’onglet Actions. La première semaine de chaque mois, une copie est conservée dans les releases du dépôt, sans limite de durée.
- Prérequis : un **dépôt privé** (une sauvegarde contient des données) et le secret `DATABASE_URL_SAUVEGARDE` (URL de la base active). Le workflow refuse un dépôt public.
- Restauration : `pg_restore --no-owner --no-acl --clean --if-exists -d "<URL de la base>" pilotage-AAAA-MM-JJ.dump`.

### Migration de la base (avant le 17 janvier 2027)

La base gratuite Render expire. Procédure : créer une base PostgreSQL gratuite externe, renseigner `NOUVELLE_BASE_URL` dans Render. L’application copie les données une seule fois (`scripts/preparer-base.ts`, `src/lib/bascule-base.ts`). Garder exactement la même `TOKEN_ENCRYPTION_KEY`. Contrôler ensuite la connexion et les exports.

### GitHub Pages et visibilité du dépôt : décision à prendre

Ce dépôt publie aussi le site « KULTURA TV » par GitHub Pages. Ne pas désactiver GitHub Pages et ne pas rendre le dépôt privé sans décision explicite : cela arrête ce site sur le plan gratuit. Les sauvegardes exigent un dépôt privé. Il faut donc soit un dépôt privé dédié à l’application, soit ce dépôt rendu privé.

### Limites des offres gratuites

- Base Render : expire le 17 janvier 2027.
- Application Render : se met en veille après 15 minutes sans trafic. Le premier chargement peut être lent. La passe de collecte la réveille.
- GitHub Actions : le planificateur n’est pas garanti à la minute près. Sur un dépôt public, les workflows planifiés peuvent être suspendus après 60 jours sans activité. Un commit les relance.
- Tokens Meta : les tokens de Page de longue durée expirent. Un token d’utilisateur système, sans expiration, se crée dans Business Manager.

---

## 7. Identifiants des pages

- Les pages dont l’URL contient `profile.php?id=` ont leur identifiant numérique renseigné (migration 002).
- Tsidika (`gazetytsidika`) et Fanilon (`FaniloMpandraharaha`) n’ont que leur nom d’utilisateur. Leur identifiant est « À compléter » tant qu’il n’est pas résolu.
- Résolution : `npx tsx src/worker/resoudre.ts`. Elle nécessite le token de la page.

---

## 8. Accès aux pages : état actuel

| Page | Accès | Collecte |
|---|---|---|
| Natiora Kely | Disponible, statut « actif » | Active |
| Les 6 autres | En attente du token Meta | Aucune tant que le token n’est pas saisi et le statut n’est pas « actif » |

Pour activer une page : obtenir son token, le saisir dans Réglages > Pages et accès Meta (administrateur), puis passer son statut à « actif ». La passe suivante la prend en charge.

---

## 9. Exports

**Tableau Excel complet** : bouton « Télécharger le tableau Excel » dans Publications, ou Réglages > Exports. Le classeur contient 9 onglets : Tableau de bord, Publications (une ligne par publication, filtrable), Classement (les 20 meilleures publications, avec leur photo), Semaines, Mois, Jours et heures, Abonnés, Alertes, Notes et méthode. Les totaux sont des formules Excel qui se recalculent à l’ouverture. Les responsables des pages n’apparaissent jamais dans les exports.

- Paramètres : `from` et `to` au format AAAA-MM-JJ, et `page` (code d’une page, facultatif). Exemple : `/api/exports/pilotage.xlsx?from=2026-11-01&to=2026-12-25`.
- Période maximale : 400 jours. BTC est refusée (erreur 400). Sans connexion, la réponse est 401.
- Le lien doit être ouvert depuis l’application, connecté. Un lien ouvert depuis un autre site ne transmet pas la session.

**CSV des publications** : `/api/exports/publications.csv`. Les valeurs commençant par une formule sont neutralisées.

---

## 10. Règles de calcul

- **Taux d’engagement** = (J’aime + commentaires + partages) ÷ portée. Si la portée manque, le dénominateur est le nombre d’abonnés à la capture, indiqué dans la colonne « Base du taux ».
- **Progression** = abonnés actuels ÷ cible × 100. La barre est plafonnée à 100 %, la valeur réelle reste affichée.
- **Statut de l’objectif** : « En avance » ou « En retard » si la progression réelle s’écarte de plus de 5 points de la progression attendue (linéaire entre la date de départ et la date de fin de l’objectif). Sans date de départ : « À compléter ».
- **Score /100** : progression vers l’objectif (30 points), engagement moyen relatif à la meilleure page (25 points), portée moyenne relative (20 points), ramenés sur 100. Une composante sans donnée n’est pas comptée comme zéro : le score est marqué « partiel ».
- **Indice vs moyenne** : taux de la publication ÷ taux moyen de la période. 2,00× signifie deux fois la moyenne.
- **Classement** : taux d’engagement, puis J’aime, puis date. Le ton et l’appel à l’action sont détectés par des règles simples, à vérifier. Le sujet est à compléter à la main.

---

## 11. Alertes automatiques

Seuils actuels, à valider :

- **Page sans publication récente** : plus de 7 jours sans publication.
- **Objectif en retard** : au rythme observé hors pics, l’objectif ne sera pas atteint à la date de fin. Calcul après au moins 14 jours de relevés d’abonnés.
- **Publication forte** : taux au moins 2 fois supérieur à la moyenne des autres publications des 30 derniers jours, avec au moins 5 autres publications. Une alerte par publication.
- **Base de données à migrer** : 30 jours avant la date d’expiration (`BASE_EXPIRE_LE`).
- **Collecte arrêtée** : aucune passe réussie enregistrée.
- **Accès Meta refusé** (erreur 401 ou 403), **Collecte échouée**, **Nouvelle tentative de collecte**, **Publication détectée tard**, **Donnée indisponible**.

Les alertes sont recalculées à chaque passe et à l’ouverture de l’application, sans doublon.

---

## 12. Limites connues et points à compléter

- Meta ne renvoie pas toujours les vues et la portée : ces valeurs affichent « Donnée indisponible ».
- Les noms de métriques Meta évoluent : une métrique non renvoyée devient « Donnée indisponible ». Vérifier la liste à chaque changement de version.
- Dates de départ des objectifs : à compléter dans l’application pour que le statut s’affiche.
- Photos : Facebook peut faire expirer les liens des photos. Une photo manquante se rajoute à la main depuis la fiche de la publication.
- Passe toutes les 30 minutes : une capture a lieu au plus tard 30 à 45 minutes après l’échéance des 36 heures.
- Score : trois composantes (progression, engagement, portée). La croissance des abonnés et la régularité ne sont pas encore calculées.
- Selon les permissions accordées, Meta peut demander une revue de l’application avant certains accès.

---

## 13. Vérifications

Dernière vérification du code : typage sans erreur, 164 tests réussis et 1 ignoré (test d’intégration des comptes, exécuté seulement sur une base locale), build du site sans erreur, audit des dépendances de production sans vulnérabilité, installation propre des verrous (`npm ci`).

Test de bout en bout en local, sur PostgreSQL 16 : site et API sur une même adresse, export Excel complet, refus sans connexion (401), refus de BTC (400).
