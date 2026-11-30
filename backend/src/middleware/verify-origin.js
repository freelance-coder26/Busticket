// Les routes qui ne s'appuient que sur le cookie de renouvellement (pas d'en-tête Authorization) doivent
// vérifier l'origine pour limiter le risque CSRF : un navigateur envoie toujours cet en-tête sur une requête
// inter-origines, alors qu'un client non-navigateur (sans notion de CSRF) n'en envoie simplement aucun.
import { allowedOrigins } from "../config/cors.js";
import { HttpError } from "../utils/http-error.js";

export function verifyOrigin(request, _response, next) {
  const origin = request.headers.origin;
  if (origin && !allowedOrigins.has(origin)) {
    return next(new HttpError(403, "Origine non autorisée.", "ORIGINE_INVALIDE"));
  }
  next();
}
