// Les routes qui ne s'appuient que sur le cookie de renouvellement (pas d'en-tête Authorization) doivent
// vérifier l'origine pour limiter le risque CSRF : un navigateur envoie toujours cet en-tête sur une requête
// inter-origines, alors qu'un client non-navigateur (sans notion de CSRF) n'en envoie simplement aucun.
import { allowedOrigins } from "../config/cors.js";
import { HttpError } from "../utils/http-error.js";

export function verifyOrigin(request, _response, next) {
  const origin = request.headers.origin;
  if (origin) {
    if (!allowedOrigins.has(origin)) return next(new HttpError(403, "Origine non autorisée.", "ORIGINE_INVALIDE"));
    return next();
  }
  // Pas d'en-tête Origin : repli sur Referer avant de faire confiance par défaut, pour le cas où un
  // navigateur (WebView non standard, proxy) omettrait Origin sur une requête inter-origines tout en
  // envoyant encore Referer. Si aucun des deux n'est présent, le client n'est pas un navigateur
  // (l'app Capacitor et les appels directs à l'API n'envoient ni l'un ni l'autre) : CSRF ne s'applique
  // pas à ce genre de client, on laisse passer comme avant.
  const referer = request.headers.referer;
  if (!referer) return next();
  if ([...allowedOrigins].some((allowed) => referer === allowed || referer.startsWith(`${allowed}/`))) {
    return next();
  }
  return next(new HttpError(403, "Origine non autorisée.", "ORIGINE_INVALIDE"));
}
