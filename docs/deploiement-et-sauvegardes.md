# Installation, déploiement et sauvegardes

## Prérequis

- Node.js compatible avec les dépendances du dépôt, npm et PostgreSQL.
- Un nom DNS et un certificat TLS pour l'API de production.
- Pour compiler l'application receveur Android : JDK 17, Android Studio/SDK et Capacitor; voir [phase-3-receiver.md](./phase-3-receiver.md).

## Installation locale

Depuis `backend/` sous PowerShell :

```powershell
Copy-Item .env.example .env
# Renseigner DATABASE_URL, JWT_ACCESS_SECRET (32 caractères aléatoires minimum) et WEB_ORIGIN.
npm ci
npm run db:generate
npm run db:validate
npm run db:migrate
npm test
npm start
```

Depuis `frontend/` :

```powershell
npm ci
$env:NEXT_PUBLIC_API_URL = "http://localhost:3001/api"
npm run build
```

Le frontend est exporté statiquement dans `frontend/out/`. Servir ce répertoire depuis un hébergement web statique et configurer `WEB_ORIGIN` avec son origine exacte. L'API est un processus Node séparé; mettre un proxy inverse HTTPS devant elle et ne pas exposer PostgreSQL sur Internet.

## Déploiement

1. Préparer PostgreSQL et fournir les secrets via le gestionnaire de secrets de la plateforme (pas dans Git, une image ou les journaux).
2. Installer les dépendances verrouillées avec `npm ci`, générer Prisma (`npm run db:generate`) et appliquer uniquement les migrations versionnées avec `npm run db:deploy`.
3. Déployer l'API derrière HTTPS et définir `DATABASE_URL`, `JWT_ACCESS_SECRET` aléatoire, `WEB_ORIGIN` et les paramètres métier nécessaires.
4. Construire le frontend avec `NEXT_PUBLIC_API_URL` pointant sur l'API HTTPS publique, puis publier `frontend/out/`.
5. Pour Android, reconstruire l'APK après avoir défini l'URL API de production; ne pas utiliser `localhost` sur un appareil physique.
6. Vérifier `/api/health`, la connexion, la lecture de ressources, un rapport et une exportation avant ouverture aux utilisateurs.

Ne pas utiliser `db:migrate` en production; cette commande est destinée au développement. Vérifier les migrations et prévoir une fenêtre de maintenance avant `db:deploy`.

## Mise à jour OTA de l'app receveur (Android)

L'APK receveur embarque `@capgo/capacitor-updater` en mode "No Cloud" auto-hébergé (voir `frontend/capacitor.config.ts`, `backend/src/routes/app-updates.js` et `frontend/features/receiver/app-updater.js`) : une fois cette version installée sur un appareil, les mises à jour du JavaScript/HTML/CSS (nouvelles fonctionnalités, correctifs) se propagent sans réinstallation manuelle de l'APK. Seul le code web est concerné; un changement natif (nouveau plugin Capacitor, permission Android) exige toujours une reconstruction et une réinstallation de l'APK.

Pour publier une nouvelle version :

```powershell
cd frontend
$env:NEXT_PUBLIC_API_URL = "https://api.exemple.com/api"   # URL publique, jamais localhost
npm run build

cd ../backend
npm run app-update:publish -- --version 1.2.3
```

Le script (`backend/scripts/publish-app-update.js`) zippe `frontend/out/`, calcule lui-même le sha256 (jamais fourni par l'appelant) et écrit un nouveau bundle en base (table `MiseAJourApp`, stockée comme le reste des données métier — donc couverte par les mêmes sauvegardes planifiées ci-dessous, sans volume ni infrastructure supplémentaire). Il accède directement à la base via Prisma, sur le même modèle que `prisma/seed.js` : il n'existe volontairement aucun endpoint HTTP d'upload (le corps JSON de l'API est limité à 256 ko).

L'app receveur interroge `GET /app-updates/android/latest` (route publique) à chaque reprise de connexion et télécharge la nouvelle version en arrière-plan si elle diffère de la version active; elle ne l'applique jamais immédiatement (`next()`, jamais `set()`) pour ne pas interrompre une vente en cours — l'activation a lieu à la prochaine mise en arrière-plan ou au redémarrage de l'app. Un bundle qui échoue à démarrer (erreur JavaScript bloquante) revient automatiquement à la dernière version qui fonctionnait (`notifyAppReady()`, appelé au tout début du démarrage).

## Sauvegarde PostgreSQL

Planifier une sauvegarde cohérente et chiffrée, stockée hors du serveur de base, avec des droits d'accès restreints. Une sauvegarde de volume/serveur n'est pas un substitut à `pg_dump`.

`backend/scripts/backup.ps1` automatise l'exemple ci-dessous : il vérifie en plus le code de sortie de `pg_dump` ET la taille du fichier produit avant de considérer la sauvegarde réussie (un `pg_dump` interrompu peut sortir en code 0 avec un fichier tronqué).

```powershell
$env:DATABASE_URL = "postgresql://user:password@host:5432/busticket"
cd backend
npm run db:backup
# ou directement : ./scripts/backup.ps1 -OutDir ./backups
```

Protéger et transférer le fichier produit (`backend/backups/busticket-AAAAMMJJ-HHMMSS.dump`) vers un stockage chiffré distinct, puis considérer la tâche réussie seulement une fois ce transfert fait. Ne pas inclure `.env` dans l'archive.

Après chaque sauvegarde réussie, `backup.ps1` purge automatiquement les `.dump` locaux plus anciens que `-RetentionDays` (30 par défaut) dans `-OutDir` — ce dossier n'étant qu'un espace de travail local, pas le stockage chiffré distant où les fichiers doivent déjà avoir été transférés. Ajuster `-RetentionDays` (ou le mettre à `0` pour désactiver la purge) selon la fréquence réelle du transfert manuel vers le stockage distant.

### Planification automatique (ne plus dépendre d'une exécution manuelle)

Sur le serveur de production (Windows), exécuter une seule fois, en administrateur, après avoir défini `DATABASE_URL` comme variable d'environnement **système** (pas seulement de session, pour que la tâche planifiée y ait accès) :

```powershell
[Environment]::SetEnvironmentVariable("DATABASE_URL", "postgresql://user:password@host:5432/busticket", "Machine")
cd backend
./scripts/schedule-backup.ps1 -At "03:00"
```

Cela enregistre une tâche planifiée Windows (`Busticket-Backup-PostgreSQL`) qui exécute `backup.ps1` chaque jour via `scripts/run-backup-and-log.ps1`, un wrapper qui journalise horodatage, sortie et code de sortie dans `backend/backups/backup-tache-planifiee.log` — à vérifier régulièrement, puisqu'aucune alerte automatique n'est envoyée en cas d'échec (pg_dump absent, base injoignable, disque plein…) sans outil d'observabilité branché par ailleurs. Ce fichier de journal est lui-même tronqué automatiquement (ne garde que les dernières lignes) dès qu'il dépasse `-MaxLogSizeMo` (5 Mo par défaut), pour ne pas grossir indéfiniment.

Sur un serveur Linux, l'équivalent est une entrée cron appelant le même wrapper via PowerShell (`pwsh`) si disponible, ou un script shell reproduisant la même logique de journalisation ; les scripts fournis ici ne couvrent que Windows, cohérent avec `backup.ps1`/`restore-test.ps1` déjà écrits en PowerShell.

Le transfert vers un stockage chiffré distinct (voir ci-dessus) reste, lui, une étape séparée à automatiser selon la solution de stockage retenue par l'équipe.

## Test de restauration

`backend/scripts/restore-test.ps1` automatise le test de restauration : il refuse de s'exécuter si `$env:RESTORE_DATABASE_URL` est absent ou identique à `DATABASE_URL` (pour ne jamais écraser une base en cours d'usage), restaure le dump dans une base de TEST dédiée, puis vérifie que les migrations sont appliquées et que les tables métier (transporteur, vente, annulation, journal d'audit) sont lisibles. Il affiche un résumé (date, durée, comptages) à reporter dans le journal de sauvegarde de l'équipe :

```powershell
$env:RESTORE_DATABASE_URL = "postgresql://user:password@localhost:5432/busticket_restore"
cd backend
npm run db:restore-test -- -DumpFile ./backups/busticket-AAAAMMJJ-HHMMSS.dump
```

Restaurer régulièrement (voir la fréquence que l'équipe retient), puis supprimer la base de test selon la procédure retenue. Documenter la date, le résultat, la durée de restauration et les éventuels écarts affichés par le script. Définir une fréquence et une durée de rétention adaptées aux obligations de l'exploitation.

## Observabilité

Chaque requête HTTP est journalisée en JSON structuré sur la sortie standard (`backend/src/middleware/access-log.js`) : méthode, route, code de statut, durée en millisecondes, horodatage et `requestId` (le même identifiant de corrélation que celui renvoyé au client dans l'en-tête `x-request-id` et déjà utilisé par `error-handler.js` pour les erreurs serveur). Aucun compte ni service tiers n'est nécessaire : rediriger la sortie standard du processus Node vers un fichier ou l'agrégateur de logs de la plateforme d'hébergement suffit à l'exploiter.

Ce journal ne remplace pas un outil d'alerting : il faut le consulter (ou le brancher à un outil existant côté infrastructure) pour détecter un pic d'erreurs 5xx ou de latence. Il est volontairement minimal — l'ajout d'un service d'observabilité tiers (métriques, traces, alertes) reste un choix à part, à faire si le volume de trafic le justifie.

## Rotation de JWT_ACCESS_SECRET

`JWT_ACCESS_SECRET` signe tous les jetons d'accès ; `JWT_ACCESS_SECRET_PREVIOUS` (facultatif, voir `.env.example`) permet de la faire tourner sans déconnecter tout le monde au redémarrage. Seule `JWT_ACCESS_SECRET` sert à signer les nouveaux jetons ; les deux sont acceptées en vérification tant que `JWT_ACCESS_SECRET_PREVIOUS` est définie.

1. Déplacer la valeur actuelle de `JWT_ACCESS_SECRET` vers `JWT_ACCESS_SECRET_PREVIOUS`, puis générer une nouvelle valeur aléatoire (au moins 32 caractères) pour `JWT_ACCESS_SECRET`. Redéployer : les jetons déjà émis restent valides, les nouveaux sont signés avec la nouvelle clé.
2. Attendre au moins `OFFLINE_SESSION_MAX_DAYS` jours (14 par défaut) + la durée de `ACCESS_TOKEN_TTL` (15 minutes par défaut), pour laisser le temps à tout jeton émis sous l'ancienne clé — y compris celui d'un appareil receveur resté hors ligne — d'expirer naturellement.
3. Retirer `JWT_ACCESS_SECRET_PREVIOUS` et redéployer. L'ancienne clé n'est alors plus acceptée nulle part.

À faire immédiatement (hors de cette procédure planifiée) si `JWT_ACCESS_SECRET` a fuité : générer une nouvelle valeur et redéployer sans jamais la mettre dans `JWT_ACCESS_SECRET_PREVIOUS` — tous les jetons d'accès en circulation doivent être invalidés tout de suite, au prix de déconnecter tout le monde (y compris les receveurs hors ligne, qui devront se reconnecter avant de pouvoir resynchroniser).

## Retrait d'un transporteur

Un transporteur ne peut jamais être supprimé une fois qu'il a de la donnée (ventes, services, etc.) : chaque table métier référence `Transporteur` avec `onDelete: Restrict`, précisément pour protéger l'historique financier d'une suppression en cascade. Pour retirer un transporteur qui cesse son activité :

1. `PATCH /transporteurs/:id` avec `{ "actif": false }` (administrateur plateforme). Tous ses comptes utilisateurs perdent immédiatement l'accès (`authenticate` et `/auth/login` refusent tout compte dont le transporteur n'est plus `actif`), sans rien supprimer : ventes, services et journal d'audit restent consultables pour l'historique et la comptabilité.
2. Il n'y a volontairement pas de statut d'archivage distinct : `actif=false` *est* le mécanisme d'archivage. Un futur besoin d'anonymisation (RGPD ou équivalent local) resterait une opération séparée et explicite, à ne jamais faire par suppression directe en base.
3. Pour réactiver un transporteur réactivé plus tard, repasser `actif` à `true` par le même endpoint.

## Contrôles de sécurité avant mise en production

- HTTPS obligatoire; secrets injectés à l'exécution et rotation de `JWT_ACCESS_SECRET` organisée (voir « Rotation de JWT_ACCESS_SECRET » ci-dessus).
- `WEB_ORIGIN` restreint aux origines de confiance; `DATABASE_URL` accessible uniquement depuis le backend.
- Limitation des connexions : 10 tentatives par fenêtre de 15 minutes et par IP. Compléter par les protections du proxy/pare-feu en production.
- Vérifier les rôles, l'isolation tenant et les validations serveur avec les tests; ne pas considérer le filtrage de menus frontend comme une permission.
- Un audit ciblé des contrôles d'isolation, permissions, limitation de connexion et validation des entrées n'a relevé aucune vulnérabilité exploitable dans le périmètre revu. Les tests d'intégration PostgreSQL restent requis avant déploiement.
