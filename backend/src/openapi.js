// Documentation d'API écrite à la main à partir des routes réelles (zéro dépendance supplémentaire) :
// un contrat de référence pour une nouvelle équipe ou une intégration tierce, servi en JSON et via Swagger UI.
// Les schémas de requête détaillés (zod) restent la source de vérité dans chaque route ; ce document décrit
// les endpoints, leurs paramètres et leurs réponses au niveau utile à une intégration, pas un miroir exhaustif.
function errorResponse(description) {
  return {
    description,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: {
            erreur: { type: "string" },
            code: { type: "string" },
            details: { type: "array", items: { type: "object", properties: { champ: { type: "string" }, message: { type: "string" } } } },
            requestId: { type: "string" },
          },
        },
      },
    },
  };
}

const idParam = (name, description) => ({
  name, in: "path", required: true, description, schema: { type: "string", format: "uuid" },
});

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Magbana API",
    version: "1.0.0",
    description:
      "API multi-transporteurs de billetterie de bus urbains. Chaque route ci-dessous existe sous /api et sous " +
      "/api/v1 (comportement identique) ; /api/v1 est le préfixe recommandé pour toute nouvelle intégration, " +
      "/api reste servi pour les appareils déjà déployés sur le terrain.",
  },
  servers: [{ url: "/api/v1" }, { url: "/api" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/health": {
      get: {
        summary: "État de santé du service",
        security: [],
        responses: { 200: { description: "Service opérationnel" }, 503: { description: "Base de données injoignable" } },
      },
    },
    "/app-updates/{plateforme}/latest": {
      get: {
        summary: "Dernière version du bundle de mise à jour OTA disponible pour une plateforme (app receveur packagée en APK, Capacitor Updater)",
        security: [],
        parameters: [{
          name: "plateforme", in: "path", required: true, description: "Plateforme packagée (seule \"android\" existe aujourd'hui)", schema: { type: "string", example: "android" },
        }],
        responses: {
          200: { description: "Dernière version publiée (version, checksum sha256, URL relative du bundle)" },
          404: errorResponse("Aucune mise à jour publiée pour cette plateforme"),
        },
      },
    },
    "/app-updates/{plateforme}/bundle/{version}": {
      get: {
        summary: "Télécharge le zip du bundle d'une version publiée (consommé directement par le plugin natif Capacitor Updater)",
        security: [],
        parameters: [
          { name: "plateforme", in: "path", required: true, schema: { type: "string", example: "android" } },
          { name: "version", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Archive zip du bundle (application/zip)" },
          404: errorResponse("Version introuvable"),
        },
      },
    },
    "/auth/login": {
      post: {
        summary: "Connexion",
        security: [],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["login", "motDePasse"], properties: { login: { type: "string" }, motDePasse: { type: "string" } } } } },
        },
        responses: {
          200: { description: "Connecté : jeton d'accès renvoyé, jeton de renouvellement posé en cookie httpOnly" },
          401: errorResponse("Identifiants incorrects"),
          429: errorResponse("Trop de tentatives"),
        },
      },
    },
    "/auth/refresh": {
      post: {
        summary: "Renouvellement du jeton d'accès via le cookie de renouvellement",
        security: [],
        responses: {
          200: { description: "Nouveau jeton d'accès" },
          401: errorResponse("Jeton de renouvellement invalide, expiré ou déjà utilisé"),
          403: errorResponse("Origine non autorisée"),
        },
      },
    },
    "/auth/logout": {
      post: { summary: "Déconnexion", responses: { 204: { description: "Déconnecté" } } },
    },
    "/auth/me": {
      get: { summary: "Profil de l'utilisateur authentifié", responses: { 200: { description: "Utilisateur courant" } } },
    },
    "/auth/sessions": {
      get: {
        summary: "Connexions actives de l'utilisateur authentifié (une par appareil/navigateur, infos indicatives)",
        responses: { 200: { description: "Liste des sessions actives" } },
      },
    },
    "/auth/sessions/{id}": {
      delete: {
        summary: "Révoque une session précise de l'utilisateur authentifié (« déconnecter cet appareil »)",
        parameters: [idParam("id", "Identifiant de la session (JetonRefresh)")],
        responses: {
          204: { description: "Session révoquée" },
          403: errorResponse("Origine non autorisée"),
          404: errorResponse("Session introuvable ou n'appartenant pas à l'utilisateur"),
        },
      },
    },
    "/auth/changer-mot-de-passe": {
      post: {
        summary: "Change le mot de passe de l'utilisateur authentifié (seule route qui lève doitChangerMotDePasse)",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["motDePasseActuel", "nouveauMotDePasse"], properties: { motDePasseActuel: { type: "string" }, nouveauMotDePasse: { type: "string", minLength: 8 } } } } },
        },
        responses: {
          200: { description: "Mot de passe changé : utilisateur renvoyé" },
          400: errorResponse("Nouveau mot de passe trop faible ou identique à l'actuel"),
          401: errorResponse("Mot de passe actuel incorrect"),
          429: errorResponse("Trop de tentatives"),
        },
      },
    },
    "/transporteurs": {
      get: { summary: "Liste des transporteurs (plateforme uniquement)", responses: { 200: { description: "Liste" } } },
      post: {
        summary: "Créer un transporteur et son compte principal (plateforme uniquement) ; identifiant et mot de passe du compte principal sont tous deux générés par le serveur",
        responses: { 201: { description: "Créé" } },
      },
    },
    "/transporteurs/{id}": {
      patch: {
        summary: "Modifier un transporteur, y compris son statut actif/inactif (plateforme uniquement)",
        parameters: [idParam("id", "Identifiant du transporteur")],
        responses: { 200: { description: "Modifié" }, 404: errorResponse("Introuvable") },
      },
    },
    "/transporteurs/stats": {
      get: {
        summary: "Statistiques agrégées par transporteur sur une période (plateforme uniquement)",
        parameters: [
          { name: "du", in: "query", required: true, schema: { type: "string", format: "date" } },
          { name: "au", in: "query", required: true, schema: { type: "string", format: "date" } },
        ],
        responses: { 200: { description: "Statistiques globales et détail par transporteur" } },
      },
    },
    "/bus": {
      get: { summary: "Liste des bus du transporteur", responses: { 200: { description: "Liste" } } },
      post: { summary: "Créer un bus", responses: { 201: { description: "Créé" } } },
    },
    "/bus/{id}": {
      patch: { summary: "Modifier un bus", parameters: [idParam("id", "Identifiant du bus")], responses: { 200: { description: "Modifié" } } },
      delete: {
        summary: "Supprimer un bus sans service rattaché",
        parameters: [idParam("id", "Identifiant du bus")],
        responses: { 204: { description: "Supprimé" }, 409: errorResponse("Bus avec services") },
      },
    },
    "/lignes": {
      get: { summary: "Liste des lignes avec leurs repères", responses: { 200: { description: "Liste" } } },
      post: { summary: "Créer une ligne et ses repères", responses: { 201: { description: "Créée" } } },
    },
    "/lignes/{id}": {
      patch: { summary: "Modifier une ligne (et éventuellement ses repères)", parameters: [idParam("id", "Identifiant de la ligne")], responses: { 200: { description: "Modifiée" } } },
      delete: {
        summary: "Supprimer une ligne sans service rattaché",
        parameters: [idParam("id", "Identifiant de la ligne")],
        responses: { 204: { description: "Supprimée" }, 409: errorResponse("Ligne avec services") },
      },
    },
    "/tarifs": {
      get: { summary: "Historique des tarifs du transporteur", responses: { 200: { description: "Liste" } } },
      post: { summary: "Ajouter un tarif daté (n'affecte jamais les ventes déjà enregistrées)", responses: { 201: { description: "Créé" } } },
    },
    "/utilisateurs": {
      get: { summary: "Liste des comptes du transporteur", responses: { 200: { description: "Liste" } } },
      post: {
        summary: "Créer un compte (gestionnaire, receveur ou contrôleur) ; identifiant et mot de passe sont tous deux générés par le serveur",
        responses: { 201: { description: "Créé" } },
      },
    },
    "/utilisateurs/{id}": {
      patch: { summary: "Modifier un compte", parameters: [idParam("id", "Identifiant de l'utilisateur")], responses: { 200: { description: "Modifié" } } },
    },
    "/chauffeurs": {
      get: {
        summary: "Liste des chauffeurs du transporteur, avec statut calculé (en poste / sans bus / inactif) et compteurs de filtre",
        parameters: [
          { name: "statut", in: "query", schema: { type: "string", enum: ["tous", "en_poste", "sans_bus", "inactifs"] } },
          { name: "recherche", in: "query", schema: { type: "string" } },
        ],
        responses: { 200: { description: "Page de chauffeurs" } },
      },
      post: {
        summary: "Créer un chauffeur (nom et téléphone requis ; adresse, date de naissance et numéro de permis facultatifs ; matricule généré par le serveur ; sans compte ni rôle)",
        responses: { 201: { description: "Créé" } },
      },
    },
    "/chauffeurs/{id}": {
      patch: {
        summary: "Modifier un chauffeur ; le désactiver clôture son attribution de bus en cours",
        parameters: [idParam("id", "Identifiant du chauffeur")],
        responses: { 200: { description: "Modifié" }, 404: errorResponse("Introuvable") },
      },
    },
    "/chauffeurs/{id}/attribution": {
      post: {
        summary: "Attribuer (ou remplacer) le bus d'un chauffeur ; conflit renvoyé si bus ou chauffeur déjà attribué ailleurs",
        parameters: [idParam("id", "Identifiant du chauffeur")],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["busId"], properties: { busId: { type: "string", format: "uuid" }, dateDebut: { type: "string", format: "date" }, confirmerRemplacement: { type: "boolean" } } } } },
        },
        responses: { 201: { description: "Attribution créée" }, 409: errorResponse("Bus ou chauffeur déjà attribué ailleurs, sans confirmerRemplacement") },
      },
      delete: {
        summary: "Retirer le chauffeur de son bus (clôture sans remplacement)",
        parameters: [idParam("id", "Identifiant du chauffeur")],
        responses: { 204: { description: "Retiré" }, 409: errorResponse("Le chauffeur n'a déjà aucun bus") },
      },
    },
    "/dashboard": {
      get: {
        summary: "Tableau de bord transporteur du jour (KPIs, évolution des recettes, top bus, activité récente)",
        parameters: [{ name: "periode", in: "query", schema: { type: "string", enum: ["7", "30", "90"] } }],
        responses: { 200: { description: "Indicateurs du tableau de bord" } },
      },
    },
    "/appareils": {
      get: { summary: "Liste des appareils du transporteur", responses: { 200: { description: "Liste" } } },
      post: { summary: "Créer un appareil (préfixe de ticket)", responses: { 201: { description: "Créé" } } },
    },
    "/appareils/{id}": {
      patch: {
        summary: "Modifier un appareil (dont son attribution à un receveur)",
        parameters: [idParam("id", "Identifiant de l'appareil")],
        responses: { 200: { description: "Modifié" }, 409: errorResponse("Receveur déjà attribué à un autre appareil") },
      },
    },
    "/services": {
      get: { summary: "Liste des services (filtrée au receveur si le rôle est RECEVEUR)", responses: { 200: { description: "Liste" } } },
      post: {
        summary: "Ouvrir un service (fige un instantané de la ligne, du bus et du tarif)",
        responses: { 201: { description: "Créé" }, 400: errorResponse("Configuration de service invalide") },
      },
    },
    "/services/{id}": {
      patch: {
        summary: "Terminer un service (arrêt administratif, sans comptage de caisse)",
        parameters: [idParam("id", "Identifiant du service")],
        responses: { 200: { description: "Modifié" }, 409: errorResponse("Service déjà terminé") },
      },
    },
    "/services/{id}/compte-cloture": {
      get: {
        summary: "Compte de clôture d'un trajet (tickets par prix, total attendu) — lecture seule, recalculé à chaque appel",
        parameters: [idParam("id", "Identifiant du service")],
        responses: { 200: { description: "Compte" }, 404: errorResponse("Service introuvable") },
      },
    },
    "/services/{id}/cloture": {
      post: {
        summary: "Clôturer un trajet avec comptage des espèces (fige le total attendu, l'écart ; bloque toute vente ultérieure)",
        parameters: [idParam("id", "Identifiant du service")],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["especesCompteesGnf"], properties: { especesCompteesGnf: { type: "integer", minimum: 0 } } } } },
        },
        responses: { 200: { description: "Trajet clôturé" }, 409: errorResponse("Trajet déjà clôturé ou terminé") },
      },
    },
    "/config-service": {
      get: {
        summary: "Configuration figée d'un service (ligne, tarif, repères) pour l'app receveur",
        parameters: [{ name: "serviceId", in: "query", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { 200: { description: "Configuration" }, 404: errorResponse("Service introuvable") },
      },
    },
    "/sync/ventes": {
      post: {
        summary: "Synchroniser un lot de ventes effectuées hors ligne (idempotent, jusqu'à 100 par appel)",
        responses: { 200: { description: "Résultat par vente (ACCEPTEE, DEJA_RECUE ou REFUSEE)" } },
      },
    },
    "/ventes": {
      get: { summary: "Lister les ventes (paginé, filtrable par bus/ligne/receveur/période/annulation)", responses: { 200: { description: "Page de ventes" } } },
    },
    "/ventes/export": {
      get: {
        summary: "Exporter les ventes d'une période en CSV ou Excel",
        parameters: [{ name: "format", in: "query", required: true, schema: { type: "string", enum: ["csv", "excel"] } }],
        responses: { 200: { description: "Fichier" } },
      },
    },
    "/ventes/{id}": {
      get: { summary: "Détail d'une vente", parameters: [idParam("id", "Identifiant de la vente")], responses: { 200: { description: "Vente" }, 404: errorResponse("Introuvable") } },
    },
    "/ventes/{id}/annulation": {
      post: {
        summary: "Annuler une vente avec motif obligatoire",
        parameters: [idParam("id", "Identifiant de la vente")],
        responses: { 201: { description: "Annulation créée" }, 409: errorResponse("Déjà annulée") },
      },
    },
    "/journal-audit": {
      get: {
        summary: "Journal d'audit du transporteur (paginé, filtrable par période/action/entité)",
        responses: { 200: { description: "Page du journal" } },
      },
    },
    "/journal-audit/export": {
      get: {
        summary: "Exporter le journal d'audit d'une période (et action/entité optionnelles) en CSV ou Excel",
        parameters: [{ name: "format", in: "query", required: true, schema: { type: "string", enum: ["csv", "excel"] } }],
        responses: { 200: { description: "Fichier" } },
      },
    },
    "/rapports": {
      get: {
        summary: "Rapport agrégé sur une période (ventes par jour/bus/ligne/receveur, écarts de versement, services actifs)",
        responses: { 200: { description: "Rapport" } },
      },
    },
    "/journees/etat": {
      get: {
        summary: "Dit si le receveur authentifié peut clôturer sa journée maintenant, et laquelle (réservé au rôle RECEVEUR)",
        responses: { 200: { description: "État (peutCloturer, raison, dateJour, trajetsEligibles)" } },
      },
    },
    "/journees/cloture": {
      post: {
        summary: "Clôturer la journée : fige un rapport journalier à partir des trajets déjà clôturés, non reportés, du jour le plus ancien en attente (réservé au rôle RECEVEUR)",
        responses: {
          201: { description: "Rapport journalier créé" },
          409: errorResponse("Un trajet est ouvert, ou aucun trajet clôturé en attente, ou journée déjà clôturée"),
          422: errorResponse("Anomalie : une vente d'un trajet déjà clôturé a été annulée depuis"),
        },
      },
    },
    "/journees": {
      get: { summary: "Liste des rapports journaliers (filtrable par bus/receveur, paginée)", responses: { 200: { description: "Page de rapports" } } },
    },
    "/journees/{id}": {
      get: {
        summary: "Détail figé d'un rapport journalier (totaux et détail par trajet)",
        parameters: [idParam("id", "Identifiant du rapport journalier")],
        responses: { 200: { description: "Rapport" }, 404: errorResponse("Introuvable") },
      },
    },
  },
};

export function openApiHandler(_request, response) {
  response.json(openApiDocument);
}

// Swagger UI est chargé depuis un CDN plutôt qu'ajouté comme dépendance npm, pour une page de documentation
// qui ne pèse rien sur le bundle serveur.
export function openApiDocsPageHandler(_request, response) {
  response.type("html").send(`<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Magbana API</title>
<link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui.css" />
</head>
<body>
<div id="swagger-ui"></div>
<script src="https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui-bundle.js"></script>
<script>window.ui = SwaggerUIBundle({ url: "/api/docs.json", dom_id: "#swagger-ui" });</script>
</body>
</html>`);
}
