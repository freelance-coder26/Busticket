// Le checksum du bundle OTA ne protège de rien si l'URL de téléchargement peut être interceptée en
// même temps (MITM) : verifierMiseAJour doit donc refuser silencieusement tout téléchargement non
// HTTPS dès que l'hôte n'est pas localhost. Fichier séparé de app-updater.test.js car API_BASE y est
// mocké avec une autre valeur (voir ce fichier pour l'explication du mock par processus de test).
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const appels = { download: [] };

mock.module("@capacitor/core", { namedExports: { Capacitor: { isNativePlatform: () => true } } });
mock.module("@capgo/capacitor-updater", {
  namedExports: {
    CapacitorUpdater: {
      async notifyAppReady() {
        return { bundle: { id: "builtin", version: "1.0.0" } };
      },
      async current() {
        return { bundle: { id: "builtin", version: "1.0.0" }, native: "1.0.0" };
      },
      async download(options) {
        appels.download.push(options);
        return { id: "bundle-x", version: options.version, downloaded: new Date().toISOString(), checksum: options.checksum ?? "", status: "pending" };
      },
      async next() {
        return { id: "bundle-x", version: "", downloaded: "", checksum: "", status: "next" };
      },
    },
  },
});
mock.module("../../services/api.js", {
  namedExports: {
    apiRequest: async (path) => {
      assert.equal(path, "/app-updates/android/latest");
      return { version: "1.3.0", checksum: "deadbeef", bundleUrl: "/app-updates/android/bundle/1.3.0" };
    },
    API_BASE: "http://exemple-non-chiffre.test/api",
  },
});

const { verifierMiseAJour } = await import("./app-updater.js");

test("verifierMiseAJour refuse de télécharger un bundle sur une URL HTTP non locale", async () => {
  await verifierMiseAJour();
  assert.equal(appels.download.length, 0, "aucun téléchargement ne doit avoir lieu sur une URL non chiffrée");
});
