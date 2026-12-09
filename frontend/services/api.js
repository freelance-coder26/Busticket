// Exporté pour features/app-updater.js : le plugin Capacitor Updater télécharge lui-même le bundle
// via son client HTTP natif, il a donc besoin d'une URL absolue (jamais relative comme ici ailleurs).
export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api").replace(/\/+$/, "");
const SESSION_KEY = "busticket-admin-session";
// Le jeton d'accès ne vit qu'en mémoire : jamais persisté, pour limiter l'impact d'une XSS.
// Le jeton de renouvellement n'est plus connu du JavaScript : il voyage en cookie HttpOnly.
let memoryAccessToken = null;
let refreshPromise = null;
// Mémorise le choix "Rester connecté" du dernier login explicite : le renouvellement silencieux du
// jeton et l'écran de changement de mot de passe rappellent setSession sans repréciser ce choix, et
// doivent malgré tout continuer à écrire dans le même espace de stockage (localStorage ou sessionStorage).
let rememberSession = true;

export function getSession() {
  if (typeof window === "undefined") return null;
  const fromLocal = window.localStorage.getItem(SESSION_KEY);
  // Resynchronise le choix "Rester connecté" sur le stockage où la session a réellement été trouvée,
  // AVANT tout appel implicite à setSession() (ex. renouvellement de jeton) qui suivrait dans le même
  // chargement de page : sans ça, rememberSession restait figé à sa valeur par défaut (true) après un
  // rechargement, et un renouvellement silencieux réécrivait en localStorage une session que
  // l'utilisateur avait explicitement choisi de ne pas conserver (sessionStorage).
  rememberSession = fromLocal != null;
  const value = fromLocal ?? window.sessionStorage?.getItem(SESSION_KEY);
  if (!value) return null;
  try {
    const cached = JSON.parse(value);
    return { ...cached, accessToken: memoryAccessToken };
  } catch (error) {
    window.localStorage.removeItem(SESSION_KEY);
    window.sessionStorage?.removeItem(SESSION_KEY);
    throw new Error("La session enregistrée est illisible. Veuillez vous reconnecter.", { cause: error });
  }
}

// remember=false (case "Rester connecté" décochée) : la session ne survit pas à la fermeture de
// l'onglet, via sessionStorage plutôt que localStorage.
export function setSession(session, remember = rememberSession) {
  rememberSession = remember;
  memoryAccessToken = session.accessToken ?? null;
  const value = JSON.stringify({ utilisateur: session.utilisateur });
  if (remember) {
    window.localStorage.setItem(SESSION_KEY, value);
    window.sessionStorage?.removeItem(SESSION_KEY);
  } else {
    window.sessionStorage.setItem(SESSION_KEY, value);
    window.localStorage.removeItem(SESSION_KEY);
  }
}

export function clearSession() {
  memoryAccessToken = null;
  window.localStorage.removeItem(SESSION_KEY);
  window.sessionStorage?.removeItem(SESSION_KEY);
}

async function doRefresh() {
  const response = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    credentials: "include",
  });
  if (response.status === 401) return null;
  const renewed = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(renewed.erreur || `Erreur HTTP ${response.status}`);
    error.code = renewed.code;
    error.status = response.status;
    throw error;
  }
  setSession(renewed);
  return getSession();
}

async function renewSession() {
  if (refreshPromise) return refreshPromise;

  // Le cookie de renouvellement est à usage unique et partagé par tous les onglets du même navigateur
  // (voir backend/src/routes/auth.js) : si deux onglets l'utilisent en même temps (ex. le jeton d'accès
  // de 15 min expire dans les deux à peu près ensemble), le serveur traite le second comme un rejeu — vol
  // potentiel — et révoque TOUTE la famille de jetons actifs, y compris celui que le premier onglet vient
  // de recevoir légitimement : les deux onglets se retrouvent déconnectés d'un coup (mesuré en pratique).
  // navigator.locks force les onglets à se renouveler l'un après l'autre : le second attend la fin du
  // premier, puis repart avec le cookie déjà renouvelé, sans jamais le lui disputer. Navigateur trop
  // ancien sans cette API : on retombe sur le comportement d'avant (le risque reste, mais rien ne régresse).
  refreshPromise = typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request("busticket-auth-refresh", doRefresh)
    : doRefresh();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

// Au premier montage d'une page, le jeton d'accès vient toujours d'être perdu (voir plus haut) et le
// stockage côté client (localStorage/sessionStorage) peut lui aussi être vide sans que la session soit
// réellement terminée : navigation privée, éviction mémoire du navigateur mobile, nettoyage d'onglet…
// Le seul signal fiable à ce stade est le cookie de renouvellement, invisible du JS mais toujours valide
// jusqu'à son expiration. Tenter une restauration silencieuse ici évite de renvoyer vers la connexion un
// utilisateur dont la session serveur est pourtant toujours active.
export async function restoreSession() {
  const saved = getSession();
  if (saved) return saved;
  try {
    return await renewSession();
  } catch {
    return null;
  }
}

export async function apiRequest(path, { method = "GET", body, retry = true } = {}) {
  let session = getSession();
  const headers = {
    ...(body === undefined ? {} : { "content-type": "application/json" }),
    ...(session?.accessToken ? { authorization: `Bearer ${session.accessToken}` } : {}),
  };
  let response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: "include",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  if (response.status === 401 && retry && session?.utilisateur && !path.startsWith("/auth/")) {
    session = await renewSession();
    if (session) {
      response = await fetch(`${API_BASE}${path}`, {
        method,
        headers: {
          ...headers,
          authorization: `Bearer ${session.accessToken}`,
        },
        credentials: "include",
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } else {
      clearSession();
    }
  }

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.erreur || `Erreur HTTP ${response.status}`);
    error.code = payload.code;
    error.status = response.status;
    // Porté par certaines erreurs métier (ex. ATTRIBUTION_CONFLIT, voir backend/src/utils/http-error.js)
    // pour que l'appelant construise un message précis sans reparser le texte de l'erreur.
    error.details = payload.details;
    throw error;
  }
  return payload;
}

export async function apiDownload(path, { retry = true } = {}) {
  let session = getSession();
  let response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    headers: session?.accessToken ? { authorization: `Bearer ${session.accessToken}` } : {},
  });

  if (response.status === 401 && retry && session?.utilisateur && !path.startsWith("/auth/")) {
    session = await renewSession();
    if (session) {
      response = await fetch(`${API_BASE}${path}`, {
        credentials: "include",
        headers: { authorization: `Bearer ${session.accessToken}` },
      });
    } else {
      clearSession();
    }
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.erreur || `Erreur HTTP ${response.status}`);
    error.code = payload.code;
    error.status = response.status;
    throw error;
  }
  return response.blob();
}
