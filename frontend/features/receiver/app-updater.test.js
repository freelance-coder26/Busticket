// Mise à jour OTA (Capacitor Updater, mode "No Cloud") : app-updater.js mocké en app native. Chaque
// spécificateur ne se mocke qu'une seule fois par processus de test (voir
// test/components/LoginPage.native.test.tsx) : les mocks sont donc posés une fois au chargement du
// fichier, puis reconfigurés avant chaque test via beforeEach plutôt que ré-enregistrés. Le cas "hors
// app Android" (no-op) vit dans app-updater.non-native.test.js, pas ici.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const appels = { notifyAppReady: 0, download: [], next: [] };
let versionActuelle = "1.0.0";
let bundleIdSuivant = "bundle-1";
let apiRequestImpl = async () => { throw new Error("apiRequest non configuré pour ce test."); };

mock.module("@capacitor/core", { namedExports: { Capacitor: { isNativePlatform: () => true } } });
mock.module("@capgo/capacitor-updater", {
  namedExports: {
    CapacitorUpdater: {
      async notifyAppReady() {
        appels.notifyAppReady += 1;
        return { bundle: { id: "builtin", version: versionActuelle } };
      },
      async current() {
        return { bundle: { id: "builtin", version: versionActuelle }, native: versionActuelle };
      },
      async download(options) {
        appels.download.push(options);
        return { id: bundleIdSuivant, version: options.version, downloaded: new Date().toISOString(), checksum: options.checksum ?? "", status: "pending" };
      },
      async next(options) {
        appels.next.push(options);
        return { id: options.id, version: "", downloaded: "", checksum: "", status: "next" };
      },
    },
  },
});
mock.module("../../services/api.js", {
  namedExports: {
    apiRequest: (...args) => apiRequestImpl(...args),
    API_BASE: "http://localhost:3001/api",
  },
});

const { confirmerDemarrageApp, verifierMiseAJour } = await import("./app-updater.js");

beforeEach(() => {
  versionActuelle = "1.0.0";
  bundleIdSuivant = "bundle-1";
  appels.notifyAppReady = 0;
  appels.download.length = 0;
  appels.next.length = 0;
  apiRequestImpl = async () => { throw new Error("apiRequest non configuré pour ce test."); };
});

test("confirmerDemarrageApp appelle notifyAppReady sur une app native", async () => {
  await confirmerDemarrageApp();
  assert.equal(appels.notifyAppReady, 1);
});

test("verifierMiseAJour ne télécharge rien si la version disponible est déjà active", async () => {
  versionActuelle = "1.2.0";
  apiRequestImpl = async () => ({ version: "1.2.0", checksum: "abc", bundleUrl: "/app-updates/android/bundle/1.2.0" });
  await verifierMiseAJour();
  assert.equal(appels.download.length, 0);
  assert.equal(appels.next.length, 0);
});

test("verifierMiseAJour télécharge et programme la nouvelle version (URL absolue, checksum transmis)", async () => {
  versionActuelle = "1.2.0";
  bundleIdSuivant = "bundle-42";
  apiRequestImpl = async (path) => {
    assert.equal(path, "/app-updates/android/latest");
    return { version: "1.3.0", checksum: "deadbeef", bundleUrl: "/app-updates/android/bundle/1.3.0" };
  };
  await verifierMiseAJour();
  assert.equal(appels.download.length, 1);
  assert.deepEqual(appels.download[0], {
    version: "1.3.0",
    url: "http://localhost:3001/api/app-updates/android/bundle/1.3.0",
    checksum: "deadbeef",
  });
  assert.deepEqual(appels.next, [{ id: "bundle-42" }]);
});

test("verifierMiseAJour échoue silencieusement si l'API est injoignable (jamais bloquant pour la vente)", async () => {
  apiRequestImpl = async () => { throw new Error("hors ligne"); };
  await assert.doesNotReject(verifierMiseAJour());
  assert.equal(appels.download.length, 0);
});
