// Séparé de ReceiverPrinterPanel.test.tsx : Capacitor.getPlatform() n'est mocké qu'une seule fois par
// processus de test (voir LoginPage.*.test.tsx), donc la valeur "web" exige un fichier à part.
import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup } from "@testing-library/react";

test("hors application Android, affiche le message d'indisponibilité plutôt que les contrôles Bluetooth", async (t) => {
  t.mock.module("@capacitor/core", {
    namedExports: { Capacitor: { getPlatform: () => "web", isNativePlatform: () => false } },
  });
  t.mock.module("@capacitor-community/bluetooth-le", { namedExports: { BleClient: {} } });
  const { default: ReceiverPrinterPanel } = await import("../../features/receiver/ReceiverPrinterPanel");

  try {
    render(
      <ReceiverPrinterPanel
        printerDetailsRef={{ current: null }}
        printerStatus={{ state: "DISCONNECTED", deviceName: null, target: null, message: null }}
        printerDevices={[]}
        printerTargets={[]}
        paperWidthMm={58}
        setPaperWidthMm={() => {}}
        printerBusy={false}
        printerError=""
        setPrinterError={() => {}}
        searchPrinters={() => {}}
        connectPrinter={() => {}}
        reconnectPrinter={() => {}}
        disconnectPrinter={() => {}}
        testPrint={() => {}}
      />,
    );
    assert.ok(screen.getByText("Le Bluetooth est disponible dans l’application Android, pas dans le navigateur."));
    assert.equal(screen.queryByText("Rechercher"), null);
  } finally {
    cleanup();
  }
});
