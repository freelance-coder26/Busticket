// Le jeton de renouvellement vit dans un cookie HttpOnly plutôt que dans le corps JSON,
// pour qu'il reste inaccessible à un script exécuté dans la page (risque XSS).
const REFRESH_COOKIE_NAME = "refreshToken";

// Secure et SameSite=None doivent refléter le protocole réellement servi : un navigateur ignore
// silencieusement un cookie Secure reçu en clair, donc en local (WEB_ORIGIN en http://, voir
// .env.example et docker-compose.yml) le cookie de renouvellement ne serait jamais stocké — tout
// rechargement de page (qui vide le jeton d'accès, gardé en mémoire seulement) déconnecterait alors
// chaque utilisateur, faute de pouvoir le renouveler. SameSite=None exige Secure, donc les deux suivent
// ensemble le protocole de WEB_ORIGIN (la production, elle, est documentée comme exigeant HTTPS devant
// WEB_ORIGIN : voir docs/deploiement-et-sauvegardes.md).
const isHttpsOrigin = (process.env.WEB_ORIGIN ?? "").trim().startsWith("https://");
const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isHttpsOrigin,
  sameSite: isHttpsOrigin ? "none" : "lax",
  path: "/api",
};

// Express ne peuple req.cookies qu'avec un middleware dédié ; un seul cookie connu ne le justifie pas.
export function readRefreshCookie(request) {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() === REFRESH_COOKIE_NAME) {
      return decodeURIComponent(part.slice(separator + 1).trim());
    }
  }
  return null;
}

// Le chemin couvre /api et /api/v1 : le cookie reste valide quel que soit le préfixe appelé par le client.
// remember=false (case « Rester connecté » décochée) omet maxAge : le navigateur traite alors le cookie
// comme un cookie de session, supprimé à sa fermeture. Le jeton garde sa durée de vie normale côté
// serveur (voir JetonRefresh.expireAt) : seule sa persistance dans le navigateur change.
export function writeRefreshCookie(response, token, maxAgeMs, remember = true) {
  const options = remember ? { ...REFRESH_COOKIE_OPTIONS, maxAge: maxAgeMs } : { ...REFRESH_COOKIE_OPTIONS };
  response.cookie(REFRESH_COOKIE_NAME, token, options);
}

export function clearRefreshCookie(response) {
  response.clearCookie(REFRESH_COOKIE_NAME, REFRESH_COOKIE_OPTIONS);
}
