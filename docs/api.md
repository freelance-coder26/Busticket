# Référence API

L'API Express est exposée sous `/api` et, à l'identique, sous `/api/v1` (même comportement, mêmes routes) : `/api/v1` est le préfixe recommandé pour toute nouvelle intégration, `/api` reste servi sans date de retrait pour les appareils déjà déployés sur le terrain. Elle utilise PostgreSQL via Prisma. En production, la servir uniquement derrière HTTPS. Sauf mention contraire, les routes métier demandent `Authorization: Bearer <accessToken>`.

Une documentation interactive (OpenAPI) est servie sur `GET /api/docs` (page Swagger UI) et `GET /api/docs.json` (le document brut) — pratique pour explorer les endpoints sans relire ce fichier.

Chaque réponse d'erreur porte un champ `requestId` (répété dans l'en-tête `x-request-id`) à fournir pour qu'un incident signalé par un client puisse être retrouvé dans les logs serveur. Une erreur de validation (`DONNEES_INVALIDES`) porte en plus un tableau `details: [{ "champ": "...", "message": "..." }]`, à côté du message `erreur` résumé habituel.

`POST /auth/refresh` et `POST /auth/logout` vérifient l'en-tête `Origin` quand il est présent (toute requête de navigateur en porte un) et refusent avec `403 ORIGINE_INVALIDE` une origine hors de la liste autorisée (`WEB_ORIGIN`, l'app Capacitor) — une protection contre le CSRF sur les deux routes qui ne s'appuient que sur le cookie de renouvellement.

## Authentification et règles communes

| Méthode | Route | Accès | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Vérification de disponibilité de l'API. |
| `POST` | `/auth/login` | Public, limité à 10 tentatives par fenêtre de 15 minutes et par IP | Corps : `login`, `motDePasse`. `login` est unique sur toute la plateforme, aucun identifiant de transporteur n'est nécessaire. |
| `POST` | `/auth/refresh` | Public | Aucun corps : le jeton de renouvellement voyage dans un cookie `HttpOnly` posé à la connexion et fait tourner le jeton à usage unique. |
| `POST` | `/auth/logout` | Authentifié | Aucun corps : révoque le jeton de renouvellement lu dans le même cookie et le vide. |
| `GET` | `/auth/me` | Authentifié | Renvoie l'identité, le rôle et le transporteur du jeton. |
| `GET` | `/auth/sessions` | Authentifié | Connexions actives de l'utilisateur courant (une par appareil/navigateur) : `agentUtilisateur`, `adresseIp`, `createdAt`, `expireAt`, `remember`, `estSessionActuelle`. Informations indicatives, jamais utilisées pour une décision d'accès. |
| `DELETE` | `/auth/sessions/:id` | Authentifié | Révoque une session précise appartenant à l'utilisateur courant (« déconnecter cet appareil ») ; `404` si l'identifiant n'existe pas ou appartient à un autre utilisateur. Révoquer la session qui correspond au cookie de l'appel en cours le déconnecte aussi. |
| `POST` | `/auth/changer-mot-de-passe` | Authentifié | Corps : `motDePasseActuel`, `nouveauMotDePasse` (8 caractères minimum, différent de l'actuel). Seul moyen pour un compte de lever lui-même `doitChangerMotDePasse`. |

Les corps JSON sont validés côté serveur et les objets d'entrée rejettent les champs inattendus. Les identifiants sont des UUID. Les erreurs utilisent un statut HTTP et un objet `{ "erreur": "...", "code": "..." }`. Un jeton d'accès expire après 15 minutes par défaut (renvoyé dans la réponse JSON, à garder en mémoire côté client) ; le jeton de renouvellement est rotatif, expire après 30 jours par défaut et n'est jamais exposé en JavaScript.

Le compte principal d'un transporteur (`POST /transporteurs`) et tout compte créé via `POST /utilisateurs` reçoivent un identifiant et un mot de passe **tous deux générés par le serveur**, jamais choisis par la personne qui crée le compte : l'identifiant suit le format `{préfixe du rôle}-{suffixe aléatoire}` (ex. `rec-adbso26` pour un receveur ; préfixes `tra`/`ges`/`rec`/`ctl`), délibérément imprévisible : un identifiant deviné ne doit pas permettre de verrouiller des comptes en série (5 échecs de connexion sur un même identifiant le verrouillent 15 minutes). Le mot de passe est renvoyé une seule fois, dans `comptePrincipal.motDePasseGenere` ou `utilisateur.motDePasseGenere` selon la route ; l'identifiant généré est lui renvoyé dans `comptePrincipal.login` ou `utilisateur.login`. `PATCH /utilisateurs/:id` avec `{ "reinitialiserMotDePasse": true }` génère et renvoie de la même façon un nouveau mot de passe. Dans les trois cas, `doitChangerMotDePasse` passe à `true` sur le compte : tant qu'il reste vrai, toute route authentifiée autre que `/auth/me`, `/auth/logout` et `/auth/changer-mot-de-passe` répond `403 MOT_DE_PASSE_A_CHANGER`.

## Ressources

| Méthode | Route | Rôles |
|---|---|---|
| `GET`, `POST`, `PATCH` | `/transporteurs`, `/transporteurs/:id` | Administrateur plateforme |
| `GET`, `POST`, `PATCH`, `DELETE` | `/bus`, `/bus/:id` | Transporteur, gestionnaire |
| `GET`, `POST`, `PATCH`, `DELETE` | `/lignes`, `/lignes/:id` | Transporteur, gestionnaire |
| `GET`, `POST` | `/tarifs` | Transporteur |
| `GET`, `POST`, `PATCH` | `/utilisateurs`, `/utilisateurs/:id` | Transporteur; gestionnaire limité aux comptes receveur |
| `GET`, `POST`, `PATCH` | `/appareils`, `/appareils/:id` | Transporteur |
| `GET`, `POST`, `PATCH` | `/services`, `/services/:id` | Transporteur, gestionnaire; receveur pour ses services |
| `GET` | `/config-service?serviceId=<uuid>` | Utilisateur autorisé du transporteur |
| `GET`, `POST`, `PATCH` | `/chauffeurs`, `/chauffeurs/:id` | Transporteur, gestionnaire |
| `POST`, `DELETE` | `/chauffeurs/:id/attribution` | Transporteur, gestionnaire |

Les champs principaux sont `code`, `nom`, `versementAttenduGnf` pour un bus; `nom` et `reperes` ordonnés (`nom`, `position`) pour une ligne; `montantGnf`, `dateEffet` pour un tarif; et `busId`, `ligneId`, `receveurId`, `sens` (`ALLER` ou `RETOUR`) pour ouvrir un service. Les suppressions de bus ou lignes référencés sont refusées. Les services se terminent avec `PATCH /services/:id` et le corps `{ "statut": "TERMINE" }`.

Un chauffeur n'a pas de compte : son `matricule` (`CH-0001`…) est généré par le serveur, jamais saisi, et son `statut` (`EN_POSTE`, `SANS_BUS`, `INACTIF`) est calculé à partir de `actif` et de l'attribution en cours, jamais stocké. Désactiver un chauffeur (`PATCH` avec `{ "actif": false }`) clôture automatiquement son attribution en cours. `POST /chauffeurs/:id/attribution` (corps : `busId`, `dateDebut` optionnelle) attribue ou remplace son bus ; en cas de conflit (bus déjà conduit ou chauffeur déjà affecté ailleurs), répond `409` avec le détail à confirmer, à rappeler avec `confirmerRemplacement: true` pour l'exécuter. `DELETE /chauffeurs/:id/attribution` retire l'affectation en cours sans la remplacer.

Les ressources sont toujours filtrées par le `transporteurId` du jeton. Un identifiant de transporteur fourni par un client ne peut pas changer le tenant courant. Les receveurs ne consultent que leurs services et leurs ventes.

## Tableau de bord

| Méthode | Route | Rôles |
|---|---|---|
| `GET` | `/dashboard?periode=7` | Transporteur, contrôleur |

`periode` vaut `7`, `30` ou `90` jours (`7` par défaut, `400 PERIODE_INVALIDE` sinon) et ne couvre que la courbe `evolutionRecettes` ; les autres chiffres (bus actifs, receveurs en service, top 3 bus, répartition par ligne, activité récente) portent toujours sur la seule journée Africa/Conakry en cours. Un seul appel renvoie tout ce qu'affiche l'écran : KPIs du jour (avec variation vs hier à la même heure), courbe de recettes, top bus, répartition des recettes par ligne (pourcentages arrondis pour totaliser exactement 100), et jusqu'à 10 événements d'activité récente (ouvertures/clôtures de trajet avec écart, connexions receveur). Reste distinct de `GET /rapports`, toujours servi sans changement.

## Clôture de trajet et de journée

| Méthode | Route | Rôles |
|---|---|---|
| `GET` | `/services/:id/compte-cloture` | Transporteur, gestionnaire, receveur pour son service |
| `POST` | `/services/:id/cloture` | Transporteur, gestionnaire, receveur pour son service |
| `GET` | `/journees/etat` | Receveur authentifié |
| `POST` | `/journees/cloture` | Receveur authentifié |
| `GET` | `/journees`, `/journees/:id` | Transporteur, gestionnaire, contrôleur, receveur (ses rapports) |

`GET /services/:id/compte-cloture` recalcule, à chaque appel et sans rien enregistrer, le détail des tickets par prix (`[{ montantGnf, tickets, sousTotalGnf }]`) et le total attendu d'un trajet `OUVERT`, à partir des seules ventes actives (non annulées). `POST /services/:id/cloture` prend `{ especesCompteesGnf }` (entier ≥ 0), recalcule à nouveau ce total côté serveur (jamais celui envoyé par le client), fige `totalAttenduGnf`, `especesCompteesGnf` et `ecartGnf` sur le service et bascule son statut à `CLOTURE` dans une seule transaction. Un trajet `CLOTURE` ou `TERMINE` ne reçoit plus aucune vente (`422 TRAJET_CLOTURE` sur `/sync/ventes`) et n'est jamais réouvert. Un second appel à `/cloture` renvoie `409 TRAJET_DEJA_CLOTURE` sans rien modifier — le client le traite comme une confirmation idempotente plutôt que comme une erreur (utile après une coupure réseau juste après une clôture déjà réussie côté serveur).

Une « journée » est la date locale Africa/Conakry (UTC+0 toute l'année) de l'heure de **début** de chaque trajet. `GET /journees/etat` indique si le receveur authentifié peut clôturer sa journée maintenant : il faut qu'aucun de ses trajets ne soit `OUVERT`, et qu'au moins un trajet `CLOTURE` ne soit pas encore rattaché à un rapport; en cas de plusieurs jours en attente (retard hors ligne), c'est le plus ancien qui est proposé. `POST /journees/cloture` (sans corps) fige alors un `RapportJournalier` pour ce jour : totaux de la journée, détail figé par trajet (y compris son propre `ticketsParPrix`), à partir des trajets `CLOTURE` concernés — jamais recalculé ensuite, y compris si une vente de ces trajets est annulée après coup. Ce dernier cas (annulation après clôture du trajet) est justement détecté avant de figer le rapport : le total recalculé en direct est comparé au total figé à la clôture du trajet, et toute différence bloque la clôture de journée (`422 ANOMALIE_RAPPORT`, avec une entrée `RAPPORT_ANOMALIE` au journal d'audit) plutôt que de produire un rapport incohérent. `GET /journees` et `GET /journees/:id` ne font que lire ces instantanés déjà figés.

## Ventes, rapports et exports

| Méthode | Route | Rôles |
|---|---|---|
| `POST` | `/sync/ventes` | Receveur authentifié |
| `GET` | `/ventes?page=1&limit=25&du=AAAA-MM-JJ&au=AAAA-MM-JJ` | Transporteur, gestionnaire, contrôleur, receveur (ses ventes) |
| `GET` | `/ventes/:id` | Même contrôle tenant et receveur |
| `POST` | `/ventes/:id/annulation` | Transporteur; motif obligatoire |
| `GET` | `/ventes/export?du=AAAA-MM-JJ&au=AAAA-MM-JJ&format=csv` | Rôles autorisés à lire les ventes |
| `GET` | `/rapports?du=AAAA-MM-JJ&au=AAAA-MM-JJ` | Transporteur, contrôleur |

`du` et `au` sont inclus dans la période, au format strict `AAAA-MM-JJ`; l'export les exige tous les deux. L'export accepte `format=csv` ou `format=excel` (fichier Excel XML `.xls`). Il peut aussi recevoir les filtres `busId`, `ligneId` et `receveurId`; le rôle receveur reste limité à son propre identifiant.

L'export détaille chaque ticket, son montant, son statut (`VALIDEE` ou `ANNULEE`), le motif et la date d'annulation, ainsi qu'un champ `Comptée dans les recettes`. Une vente annulée reste visible mais porte `NON`. Les rapports et indicateurs du tableau de bord calculent les recettes uniquement à partir des ventes non annulées. Les cellules textuelles d'export sont échappées; les valeurs CSV susceptibles d'être interprétées comme une formule sont neutralisées.

Le rapport renvoie le total de tickets et recettes nettes, les annulations, les écarts de versement, les agrégats `parJour`, `parBus`, `parLigne`, `parReceveur`, `ecartsParBus` et `annulationsParReceveur`. Les libellés historiques sont tirés des instantanés sauvegardés avec chaque vente.

La synchronisation accepte `{ "ventes": [...] }` (au plus 100 éléments) et répond individuellement `ACCEPTEE`, `DEJA_RECUE` ou `REFUSEE`. Le serveur recalcule et valide le tarif et le montant; les identifiants clients rendent les renvois idempotents.

## Audit

`GET /journal-audit?page=1&limit=50` est réservé au transporteur et renvoie ses événements les plus récents, paginés (limite maximale : 100). Le journal couvre les créations/modifications/suppressions métier prises en charge, les fins de service, les annulations et les changements de transporteur. Les modifications sont consignées dans la même transaction que l'opération métier; aucun mot de passe n'est enregistré dans les instantanés.

Filtres optionnels, combinables : `du`/`au` (période, AAAA-MM-JJ, bornes incluses), `action` et `entite` (égalité exacte, ex. `action=VENTE_ANNULEE`). `GET /journal-audit/export?format=csv|excel` applique les mêmes filtres sans pagination et renvoie l'historique complet correspondant, avec la colonne Auteur renseignée.

## Mise à jour de l'application receveur (OTA)

| Méthode | Route | Accès |
|---|---|---|
| `GET` | `/app-updates/:plateforme/latest` | Public |
| `GET` | `/app-updates/:plateforme/bundle/:version` | Public |

Routes publiques, consommées uniquement par le plugin natif Capacitor Updater embarqué dans l'APK receveur (mode « No Cloud » auto-hébergé) : aucun jeton, pour permettre une vérification avant même toute connexion. `plateforme` vaut `android` aujourd'hui (seule plateforme packagée). `GET .../latest` renvoie `{ version, checksum, bundleUrl }` (`bundleUrl` est un chemin relatif, à résoudre en URL absolue côté client avant de le donner au plugin) ou `404 MISE_A_JOUR_INTROUVABLE` si aucune version n'a encore été publiée pour cette plateforme. `GET .../bundle/:version` renvoie le zip du bundle correspondant (`application/zip`) ou `404 VERSION_INTROUVABLE`.

Le `checksum` ne protège que si cette API est servie en HTTPS en production (voir l'avertissement en tête de ce document) : une URL de téléchargement interceptée en MITM permettrait de falsifier le JSON de version et le bundle ensemble. Le client receveur refuse lui-même tout téléchargement sur une URL non chiffrée hors `localhost`/`127.0.0.1`. Aucun endpoint d'upload authentifié n'existe : la publication d'une nouvelle version passe uniquement par un accès direct à la base (`backend/scripts/publish-app-update.js`), voir `docs/deploiement-et-sauvegardes.md`.
