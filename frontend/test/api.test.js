import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { apiDownload, apiRequest, getSession, setSession } from "../services/api.js";

const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;

afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  globalThis.fetch = originalFetch;
});

function installSession(session) {
  const values = new Map();
  const sessionValues = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
    // Un vrai navigateur expose toujours sessionStorage : ce mock le reflète pour que les tests ne
    // dépendent pas de l'ordre d'exécution (remember=false écrit ici, voir services/api.js).
    sessionStorage: {
      getItem: (key) => sessionValues.get(key) ?? null,
      setItem: (key, value) => sessionValues.set(key, value),
      removeItem: (key) => sessionValues.delete(key),
    },
  };
  setSession(session);
}

function jsonResponse(status, payload = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => payload,
  };
}

const session = {
  utilisateur: { id: "receiver-1", role: "RECEVEUR" },
  accessToken: "expired-access-token",
};

test("le jeton de renouvellement n'est jamais écrit dans le stockage local", async () => {
  installSession(session);
  assert.doesNotMatch(window.localStorage.getItem("busticket-admin-session"), /refreshToken|expired-access-token/);
});

test("chaque requête inclut les identifiants pour transmettre le cookie HttpOnly de renouvellement", async () => {
  installSession(session);
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return jsonResponse(200, { ok: true });
  };
  await apiRequest("/services");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.credentials, "include");
});

test("keeps the session when token refresh fails with a server error", async () => {
  installSession(session);
  globalThis.fetch = async (url) => url.endsWith("/auth/refresh")
    ? jsonResponse(500, { erreur: "Erreur interne API" })
    : jsonResponse(401);

  await assert.rejects(apiRequest("/services"), (error) => error.status === 500);
  assert.deepEqual(getSession(), session);
});

test("clears the session when the refresh token is rejected", async () => {
  installSession(session);
  globalThis.fetch = async (url) => url.endsWith("/auth/refresh")
    ? jsonResponse(401, { erreur: "Jeton invalide" })
    : jsonResponse(401);

  await assert.rejects(apiRequest("/services"), (error) => error.status === 401);
  assert.equal(getSession(), null);
});

test("shares one refresh request between concurrent API requests", async () => {
  installSession(session);
  let protectedRequests = 0;
  let refreshRequests = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      refreshRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return jsonResponse(200, {
        utilisateur: session.utilisateur,
        accessToken: "new-access-token",
      });
    }

    protectedRequests += 1;
    return protectedRequests <= 2
      ? jsonResponse(401)
      : jsonResponse(200, { ok: true });
  };

  const results = await Promise.all([
    apiRequest("/services"),
    apiRequest("/services"),
  ]);
  assert.deepEqual(results, [{ ok: true }, { ok: true }]);
  assert.equal(refreshRequests, 1);
  assert.equal(getSession().accessToken, "new-access-token");
});

test("downloads protected exports after refreshing an expired access token", async () => {
  installSession(session);
  let downloadRequests = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      return jsonResponse(200, {
        utilisateur: session.utilisateur,
        accessToken: "new-access-token",
      });
    }
    downloadRequests += 1;
    if (downloadRequests === 1) return jsonResponse(401);
    return {
      ok: true,
      status: 200,
      blob: async () => "export-data",
    };
  };

  assert.equal(await apiDownload("/ventes/export?format=csv"), "export-data");
  assert.equal(downloadRequests, 2);
  assert.equal(getSession().accessToken, "new-access-token");
});
