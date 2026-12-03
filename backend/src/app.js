// L'application Express est exportée séparément du serveur pour rendre les routes testables sans port fixe.
import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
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
import { errorHandler } from "./middleware/error-handler.js";
import { requestId } from "./middleware/request-id.js";
import { prisma } from "./db.js";
import { allowedOrigins } from "./config/cors.js";
import { rateLimitStore } from "./config/rate-limit-store.js";
import { openApiDocsPageHandler, openApiHandler } from "./openapi.js";

const app = express();

app.disable("x-powered-by");
app.use(requestId);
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

// La limitation cible la connexion afin de protéger les mots de passe sans bloquer les renouvellements.
app.use(API_PREFIXES.map((prefix) => `${prefix}/auth/login`), rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: rateLimitStore(),
  message: { erreur: "Trop de tentatives. Réessayez plus tard.", code: "TROP_DE_TENTATIVES" },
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
}

app.use((_request, response) => response.status(404).json({ erreur: "Route introuvable.", code: "ROUTE_INTROUVABLE" }));
app.use(errorHandler);

export default app;
