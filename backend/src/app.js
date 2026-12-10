// L'application Express est exportée séparément du serveur pour rendre les routes testables sans port fixe.
import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import authRoutes from "./routes/auth.js";
import transporteurRoutes from "./routes/transporteurs.js";
import busRoutes from "./routes/bus.js";
import ligneRoutes from "./routes/lignes.js";
import tarifRoutes from "./routes/tarifs.js";
import utilisateurRoutes from "./routes/utilisateurs.js";
import chauffeurRoutes from "./routes/chauffeurs.js";
import appareilRoutes from "./routes/appareils.js";
import serviceRoutes from "./routes/services.js";
import journalAuditRoutes from "./routes/journal-audit.js";
import salesRoutes from "./routes/sales.js";
import reportRoutes from "./routes/reports.js";
import journeeRoutes from "./routes/journees.js";
import dashboardRoutes from "./routes/dashboard.js";
import appUpdatesRoutes from "./routes/app-updates.js";
import { errorHandler } from "./middleware/error-handler.js";
import { requestId } from "./middleware/request-id.js";
import { accessLog } from "./middleware/access-log.js";
import { prisma } from "./db.js";
import { allowedOrigins } from "./config/cors.js";
import { rateLimitStore } from "./config/rate-limit-store.js";
import { openApiDocsPageHandler, openApiHandler } from "./openapi.js";

const app = express();

// Un seul saut de proxy de confiance (le proxy inverse HTTPS exigé devant l'API, voir
// docs/deploiement-et-sauvegardes.md) : sans ce réglage, Express ignore X-Forwarded-For et req.ip
// reste systématiquement l'adresse du proxy pour toutes les requêtes, ce qui vide de son sens la
// limitation de débit par IP (app.js, rate-limit ci-dessous) et l'IP journalisée par échec de
// connexion/session (routes/auth.js) — tout le trafic apparaîtrait alors comme une seule IP partagée.
// La valeur 1 (et non true) refuse en revanche de faire confiance à toute la chaîne
// X-Forwarded-For : un client direct ne peut donc pas usurper son IP en forgeant cet en-tête si
// l'API était un jour exposée sans proxy devant. Ajuster ce nombre si une infra future ajoute
// d'autres sauts de proxy (CDN, répartiteur de charge) devant celui-ci.
app.set("trust proxy", 1);

app.disable("x-powered-by");
app.use(requestId);
app.use(accessLog);
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
  credentials: true,
}));
app.use(express.json({ limit: "256kb" }));

// Les routes historiques (/api) restent servies à l'identique pour les appareils déjà déployés sur le
// terrain ; /api/v1 est le préfixe canonique pour toute nouvelle intégration.
const API_PREFIXES = ["/api", "/api/v1"];

// Garde-fou de base contre un usage abusif scripté, en plus de la limite stricte sur la connexion.
app.use(API_PREFIXES, rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: rateLimitStore(),
  message: { erreur: "Trop de requêtes. Réessayez plus tard.", code: "TROP_DE_REQUETES" },
}));

// Clé composite IP+login (ou IP+jeton) : une seule IP (NAT, opérateur mobile partagé par plusieurs
// receveurs) ne doit pas épuiser le quota d'un compte qu'elle n'attaque pas, ni inversement laisser un
// identifiant/jeton ciblé contourner la limite en changeant simplement d'IP.
function loginRateLimitKey(request) {
  const login = typeof request.body?.login === "string" ? request.body.login.trim().toLowerCase() : "";
  return `${ipKeyGenerator(request.ip)}:${login}`;
}
function accountRateLimitKey(request) {
  return `${ipKeyGenerator(request.ip)}:${request.headers.authorization ?? ""}`;
}

// La limitation cible la connexion afin de protéger les mots de passe sans bloquer les renouvellements.
app.use(API_PREFIXES.map((prefix) => `${prefix}/auth/login`), rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: rateLimitStore(),
  keyGenerator: loginRateLimitKey,
  message: { erreur: "Trop de tentatives. Réessayez plus tard.", code: "TROP_DE_TENTATIVES" },
}));

// Un jeton d'accès déjà en main (volé via XSS, appareil perdu non verrouillé) ne doit pas permettre plus
// de tentatives sur motDePasseActuel que la connexion n'en permet sur le même mot de passe (voir
// routes/auth.js, POST /changer-mot-de-passe).
app.use(API_PREFIXES.map((prefix) => `${prefix}/auth/changer-mot-de-passe`), rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: rateLimitStore(),
  keyGenerator: accountRateLimitKey,
  message: { erreur: "Trop de tentatives. Réessayez plus tard.", code: "TROP_DE_TENTATIVES" },
}));

// Swagger UI (chargé depuis unpkg, voir openapi.js) a besoin d'exécuter du script tiers : la CSP par
// défaut d'helmet() ci-dessus (script-src 'self') le bloquerait silencieusement. Cette surcharge ne vise
// que /api/docs, posée après le helmet() global pour que son en-tête CSP remplace celui déjà écrit.
app.use("/api/docs", helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "script-src": ["'self'", "https://unpkg.com"],
      "style-src": ["'self'", "https://unpkg.com"],
    },
  },
}));

app.get("/api/docs.json", openApiHandler);
app.get("/api/docs", openApiDocsPageHandler);

for (const prefix of API_PREFIXES) {
  // La base est interrogée pour que la supervision détecte une base de données injoignable.
  app.get(`${prefix}/health`, async (_request, response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      response.json({ statut: "ok" });
    } catch {
      response.status(503).json({ statut: "degrade", code: "BASE_INJOIGNABLE" });
    }
  });
  app.use(`${prefix}/auth`, authRoutes);
  app.use(prefix, transporteurRoutes);
  app.use(prefix, busRoutes);
  app.use(prefix, ligneRoutes);
  app.use(prefix, tarifRoutes);
  app.use(prefix, utilisateurRoutes);
  app.use(prefix, chauffeurRoutes);
  app.use(prefix, appareilRoutes);
  app.use(prefix, serviceRoutes);
  app.use(prefix, journalAuditRoutes);
  app.use(prefix, salesRoutes);
  app.use(prefix, reportRoutes);
  app.use(prefix, journeeRoutes);
  app.use(prefix, dashboardRoutes);
  app.use(prefix, appUpdatesRoutes);
}

app.use((_request, response) => response.status(404).json({ erreur: "Route introuvable.", code: "ROUTE_INTROUVABLE" }));
app.use(errorHandler);

export default app;
