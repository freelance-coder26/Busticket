// Suite "android" (Capacitor.getPlatform() === "android" → printerService.isAvailable() === true),
// qui affiche les contrôles complets. Voir ReceiverPrinterPanel.web.test.tsx pour le cas navigateur
// (un seul mock de @capacitor/core par processus de test, donc par fichier — voir LoginPage.*.test.tsx).
import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { PrinterDevice, PrinterStatus, PrinterTarget } from "../../features/receiver/useReceiverPrinter";

function statutDeBase(overrides: Partial<PrinterStatus> = {}): PrinterStatus {
  return { state: "DISCONNECTED", deviceName: null, target: null, message: null, ...overrides };
}

async function chargerPanneau(t: import("node:test").TestContext) {
  t.mock.module("@capacitor/core", {
    namedExports: { Capacitor: { getPlatform: () => "android", isNativePlatform: () => true } },
  });
  // printer-service.js importe BleClient au niveau module ; sans ce mock, le vrai plugin appelle
  // registerPlugin() contre le @capacitor/core mocké ci-dessus (incomplet) et lève une erreur au
  // chargement (voir le même motif dans printer-service.test.js).
  t.mock.module("@capacitor-community/bluetooth-le", { namedExports: { BleClient: {} } });
  const { default: ReceiverPrinterPanel } = await import("../../features/receiver/ReceiverPrinterPanel");
  return ReceiverPrinterPanel;
}

function baseProps(overrides: Record<string, unknown> = {}) {
  const calls = {
    search: 0, connect: [] as PrinterDevice[], reconnect: 0, disconnect: 0, test: 0, setError: [] as string[],
  };
  return {
    props: {
      printerDetailsRef: { current: null },
      printerStatus: statutDeBase(),
      printerDevices: [] as PrinterDevice[],
      printerTargets: [] as PrinterTarget[],
      paperWidthMm: 58 as const,
      setPaperWidthMm: () => {},
      printerBusy: false,
      printerError: "",
      setPrinterError: (message: string) => { calls.setError.push(message); },
      searchPrinters: () => { calls.search += 1; },
      connectPrinter: (device: PrinterDevice) => { calls.connect.push(device); },
      reconnectPrinter: () => { calls.reconnect += 1; },
      disconnectPrinter: () => { calls.disconnect += 1; },
      testPrint: () => { calls.test += 1; },
      ...overrides,
    },
    calls,
  };
}

test("affiche « Imprimante déconnectée » ou « Imprimante connectée » selon l'état, jamais par la seule couleur", async (t) => {
  const Panel = await chargerPanneau(t);
  try {
    const { props } = baseProps({ printerStatus: statutDeBase({ state: "DISCONNECTED" }) });
    render(<Panel {...props} />);
    assert.ok(screen.getByText("Imprimante déconnectée"));
    cleanup();

    const { props: connecte } = baseProps({ printerStatus: statutDeBase({ state: "CONNECTED" }) });
    render(<Panel {...connecte} />);
    assert.ok(screen.getByText("Imprimante connectée"));
  } finally {
    cleanup();
  }
});

test("affiche le nom de l'appareil connecté, ou un message par défaut sinon", async (t) => {
  const Panel = await chargerPanneau(t);
  try {
    const { props } = baseProps({ printerStatus: statutDeBase({ state: "CONNECTED", deviceName: "RPP02N" }) });
    render(<Panel {...props} />);
    assert.ok(screen.getByText("Appareil : RPP02N"));
    cleanup();

    const { props: sansAppareil } = baseProps();
    render(<Panel {...sansAppareil} />);
    assert.ok(screen.getByText("Aucune imprimante connectée."));
  } finally {
    cleanup();
  }
});

test("le bouton Rechercher affiche « Recherche… » pendant un scan et appelle searchPrinters", async (t) => {
  const Panel = await chargerPanneau(t);
  try {
    const { props, calls } = baseProps();
    render(<Panel {...props} />);
    const bouton = screen.getByText("Rechercher");
    fireEvent.click(bouton);
    assert.equal(calls.search, 1);
    cleanup();

    const { props: enRecherche } = baseProps({ printerStatus: statutDeBase({ state: "SCANNING" }) });
    render(<Panel {...enRecherche} />);
    assert.ok(screen.getByText("Recherche…"));
  } finally {
    cleanup();
  }
});

test("Reconnecter n'apparaît que hors connexion ; Déconnecter n'apparaît que connecté", async (t) => {
  const Panel = await chargerPanneau(t);
  try {
    const { props } = baseProps({ printerStatus: statutDeBase({ state: "DISCONNECTED" }) });
    render(<Panel {...props} />);
    assert.ok(screen.getByText("Reconnecter"));
    assert.equal(screen.queryByText("Déconnecter"), null);
    cleanup();

    const { props: connecte } = baseProps({ printerStatus: statutDeBase({ state: "CONNECTED" }) });
    render(<Panel {...connecte} />);
    assert.equal(screen.queryByText("Reconnecter"), null);
    assert.ok(screen.getByText("Déconnecter"));
  } finally {
    cleanup();
  }
});

test("Tester l'impression n'est actif que lorsque l'imprimante est connectée et libre", async (t) => {
  const Panel = await chargerPanneau(t);
  try {
    const { props: nonConnecte } = baseProps({ printerStatus: statutDeBase({ state: "DISCONNECTED" }) });
    render(<Panel {...nonConnecte} />);
    assert.equal(screen.getByText("Tester l’impression").closest("button")?.disabled, true);
    cleanup();

    const { props: occupee } = baseProps({ printerStatus: statutDeBase({ state: "CONNECTED" }), printerBusy: true });
    render(<Panel {...occupee} />);
    assert.equal(screen.getByText("Tester l’impression").closest("button")?.disabled, true);
    cleanup();

    const { props: prete, calls } = baseProps({ printerStatus: statutDeBase({ state: "CONNECTED" }) });
    render(<Panel {...prete} />);
    const bouton = screen.getByText("Tester l’impression");
    assert.equal(bouton.closest("button")?.disabled, false);
    fireEvent.click(bouton);
    assert.equal(calls.test, 1);
  } finally {
    cleanup();
  }
});

test("le sélecteur de canal d'écriture n'apparaît que s'il y a plus d'un canal disponible", async (t) => {
  const Panel = await chargerPanneau(t);
  const unCanal: PrinterTarget[] = [{ serviceUuid: "s1", characteristicUuid: "c1", writeMode: "WITH_RESPONSE" }];
  const deuxCanaux: PrinterTarget[] = [
    ...unCanal,
    { serviceUuid: "s2", characteristicUuid: "c2", writeMode: "WITHOUT_RESPONSE" },
  ];
  try {
    const { props } = baseProps({ printerTargets: unCanal });
    render(<Panel {...props} />);
    assert.equal(screen.queryByText("Canal d’écriture"), null);
    cleanup();

    const { props: deux } = baseProps({ printerTargets: deuxCanaux });
    render(<Panel {...deux} />);
    assert.ok(screen.getByText("Canal d’écriture"));
    assert.ok(screen.getByText("Canal 1 (avec réponse)"));
    assert.ok(screen.getByText("Canal 2 (sans réponse)"));
  } finally {
    cleanup();
  }
});

test("liste les appareils détectés et appelle connectPrinter au clic", async (t) => {
  const Panel = await chargerPanneau(t);
  try {
    const appareils: PrinterDevice[] = [{ deviceId: "d1", name: "RPP02N" }, { deviceId: "d2", name: "MTP-II" }];
    const { props, calls } = baseProps({ printerDevices: appareils });
    render(<Panel {...props} />);
    fireEvent.click(screen.getByText("RPP02N"));
    assert.deepEqual(calls.connect, [appareils[0]]);
  } finally {
    cleanup();
  }
});

test("un message d'erreur prend le pas sur le message de statut, les deux sont annoncés (role alert)", async (t) => {
  const Panel = await chargerPanneau(t);
  try {
    const { props } = baseProps({
      printerError: "Erreur explicite",
      printerStatus: statutDeBase({ message: "Message de statut" }),
    });
    render(<Panel {...props} />);
    const alerte = screen.getByRole("alert");
    assert.equal(alerte.textContent, "Erreur explicite");
    cleanup();

    const { props: sansErreur } = baseProps({ printerStatus: statutDeBase({ message: "Message de statut" }) });
    render(<Panel {...sansErreur} />);
    assert.equal(screen.getByRole("alert").textContent, "Message de statut");
  } finally {
    cleanup();
  }
});
