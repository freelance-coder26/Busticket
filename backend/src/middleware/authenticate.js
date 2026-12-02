// Ce middleware vérifie le jeton avant toute route et construit un contexte de tenant immuable.
import jwt from "jsonwebtoken";
import { prisma } from "../db.js";
import { HttpError } from "../utils/http-error.js";
import { getCachedTransporteurActif, setCachedTransporteurActif } from "../config/transporteur-actif-cache.js";

function accessSecret() {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_ACCESS_SECRET doit contenir au moins 32 caractères.");
  }
  return secret;
}

// Le statut de l'utilisateur (actif) reste vérifié en base à chaque requête, sans cache : c'est le
// seul champ qui doit couper l'accès immédiatement (voir routes/utilisateurs.js). Celui du
// transporteur, en revanche, est mis en cache (voir config/transporteur-actif-cache.js) car cette
// vérification s'exécute sur chaque appel authentifié alors que le statut change rarement.
async function transporteurEstActif(transporteurId) {
  const cached = getCachedTransporteurActif(transporteurId);
  if (cached !== undefined) return cached;
  const actif = Boolean(await prisma.transporteur.findFirst({
    where: { id: transporteurId, actif: true },
    select: { id: true },
  }));
  setCachedTransporteurActif(transporteurId, actif);
  return actif;
}

async function resolveUser(request) {
  const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new HttpError(401, "Authentification requise.", "AUTHENTIFICATION_REQUISE");

  const claims = jwt.verify(token, accessSecret(), { algorithms: ["HS256"] });
  if (typeof claims !== "object" || typeof claims.sub !== "string") {
    throw new HttpError(401, "Jeton invalide.", "JETON_INVALIDE");
  }

  const user = await prisma.utilisateur.findFirst({
    where: { id: claims.sub, actif: true, transporteurId: claims.transporteurId ?? null },
    select: { id: true, transporteurId: true, login: true, nom: true, role: true, actif: true, doitChangerMotDePasse: true },
  });
  if (!user || (user.transporteurId && !(await transporteurEstActif(user.transporteurId)))) {
    throw new HttpError(401, "Compte inactif ou introuvable.", "COMPTE_INACTIF");
  }
  return user;
}

function wrapAuthMiddleware(handler) {
  return async (request, _response, next) => {
    try {
      await handler(request);
      next();
    } catch (error) {
      if (error instanceof HttpError) return next(error);
      if (error.name === "TokenExpiredError" || error.name === "JsonWebTokenError") {
        return next(new HttpError(401, "Jeton invalide ou expiré.", "JETON_INVALIDE"));
      }
      return next(error);
    }
  };
}

// Tant que doitChangerMotDePasse est vrai, aucune route protégée par authenticate() n'est accessible :
// c'est ce qui rend le changement de mot de passe réellement obligatoire plutôt qu'une simple
// redirection côté client. Seules /auth/me, /auth/logout et /auth/changer-mot-de-passe utilisent la
// variante ci-dessous, qui tolère ce cas précis puisqu'elles sont le seul moyen d'en sortir.
export const authenticate = wrapAuthMiddleware(async (request) => {
  const user = await resolveUser(request);
  if (user.doitChangerMotDePasse) {
    throw new HttpError(403, "Vous devez changer votre mot de passe avant de continuer.", "MOT_DE_PASSE_A_CHANGER");
  }
  request.user = user;
});

export const authenticateMotDePasseEnAttenteAutorise = wrapAuthMiddleware(async (request) => {
  request.user = await resolveUser(request);
});
