// Le flux Bluetooth est la partie la moins couverte du projet (risque produit n°1, non testable sur matériel
// réel depuis ce poste) : ces tests simulent @capacitor/core et @capacitor-community/bluetooth-le pour vérifier
// la logique de connexion/écriture/déconnexion sans dépendre d'un appareil Android physique.
import assert from "node:assert/strict";
import test from "node:test";

// `printer-service.js` lit/écrit `window.localStorage` pour mémoriser l'imprimante choisie ; ce test tourne en
// Node pur (sans jsdom), donc un faux localStorage minimal suffit.
function fakeWindow() {
  const store = new Map();
  return {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)); },
      removeItem: (key) => { store.delete(key); },
    },
  };
}

const writableService = [{
  uuid: "service-1",
  characteristics: [{ uuid: "char-1", properties: { write: true, writeWithoutResponse: false } }],
}];

function mockBleClient({ writeCalls }) {
  return {
    initialize: async () => {},
    isEnabled: async () => true,
    requestEnable: async () => {},
    connect: async () => {},
    disconnect: async () => {},
    getServices: async () => writableService,
    write: async (deviceId, serviceUuid, characteristicUuid, data) => {
      writeCalls.push({ deviceId, serviceUuid, characteristicUuid, byteLength: data.byteLength });
    },
    writeWithoutResponse: async (deviceId, serviceUuid, characteristicUuid, data) => {
      writeCalls.push({ deviceId, serviceUuid, characteristicUuid, byteLength: data.byteLength });
    },
  };
}

test("connecte une imprimante BLE, imprime une page de test puis se déconnecte", async (t) => {
  const writeCalls = [];
  globalThis.window = fakeWindow();
  t.mock.module("@capacitor/core", { namedExports: { Capacitor: { getPlatform: () => "android" } } });
  t.mock.module("@capacitor-community/bluetooth-le", { namedExports: { BleClient: mockBleClient({ writeCalls }) } });

  const { printerService } = await import(`./printer-service.js?case=connect-${Date.now()}`);

  assert.equal(printerService.isAvailable(), true);
  assert.equal(printerService.getState().state, "DISCONNECTED");

  const targets = await printerService.connect({ deviceId: "device-1", name: "Imprimante Test" });
  assert.equal(targets.length, 1);
  assert.equal(printerService.getState().state, "CONNECTED");
  assert.equal(printerService.getState().deviceName, "Imprimante Test");
  assert.deepEqual(printerService.getSavedPrinter(), {
    deviceId: "device-1",
    deviceName: "Imprimante Test",
    serviceUuid: "service-1",
    characteristicUuid: "char-1",
    writeMode: "WITH_RESPONSE",
  });

  await printerService.testPrint(58);
  assert.ok(writeCalls.length > 0, "la page de test doit envoyer au moins un paquet BLE");
  assert.equal(printerService.getState().state, "CONNECTED");

  await printerService.disconnect();
  assert.equal(printerService.getState().state, "DISCONNECTED");
});

test("hors plateforme Android, la connexion est refusée", async (t) => {
  globalThis.window = fakeWindow();
  t.mock.module("@capacitor/core", { namedExports: { Capacitor: { getPlatform: () => "web" } } });
  t.mock.module("@capacitor-community/bluetooth-le", { namedExports: { BleClient: mockBleClient({ writeCalls: [] }) } });

  const { printerService } = await import(`./printer-service.js?case=non-android-${Date.now()}`);

  assert.equal(printerService.isAvailable(), false);
  await assert.rejects(
    () => printerService.connect({ deviceId: "device-1", name: "Imprimante Test" }),
    /Android/,
  );
});

test("une imprimante sans caractéristique inscriptible est refusée et déconnectée", async (t) => {
  globalThis.window = fakeWindow();
  const disconnectCalls = [];
  t.mock.module("@capacitor/core", { namedExports: { Capacitor: { getPlatform: () => "android" } } });
  t.mock.module("@capacitor-community/bluetooth-le", {
    namedExports: {
      BleClient: {
        ...mockBleClient({ writeCalls: [] }),
        getServices: async () => [{ uuid: "service-1", characteristics: [{ uuid: "char-1", properties: { write: false, writeWithoutResponse: false } }] }],
        disconnect: async (deviceId) => { disconnectCalls.push(deviceId); },
      },
    },
  });

  const { printerService } = await import(`./printer-service.js?case=no-writable-${Date.now()}`);

  await assert.rejects(
    () => printerService.connect({ deviceId: "device-2", name: "Imprimante sans écriture" }),
    /aucune caractéristique d’écriture/,
  );
  assert.deepEqual(disconnectCalls, ["device-2"]);
  assert.equal(printerService.getState().state, "ERROR");
});
