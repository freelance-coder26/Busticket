import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import HistoriqueEcran from "../../features/receiver/HistoriqueEcran";
import type { StoredSale } from "../../features/receiver/types";

function vente(overrides: Partial<StoredSale["data"]> = {}, statusOverrides: Partial<StoredSale> = {}): StoredSale {
  return {
    data: {
      clientVenteId: globalThis.crypto.randomUUID(),
      numeroTicket: "AB-1234-GN-20261205-0001",
      serviceId: "service-1",
      appareilId: "appareil-1",
      busCode: "AB-1234-GN",
      troncons: 2,
      prixUnitaireGnf: 2000,
      montantGnf: 4000,
      vendueAtClient: "2026-12-05T10:00:00Z",
      duplicataCount: 0,
      ...overrides,
    },
    status: "PENDING",
    message: null,
    ...statusOverrides,
  };
}

test("affiche un message différent selon qu'un trajet est en cours ou non, quand il n'y a aucune vente", () => {
  try {
    render(<HistoriqueEcran currentSales={[]} hasConfig={true} printerBusy={false} printerConnected={true} onRetrySale={() => {}} onReprintSale={() => {}} />);
    assert.ok(screen.getByText("Aucune vente enregistrée pour ce trajet."));
  } finally {
    cleanup();
  }
  try {
    render(<HistoriqueEcran currentSales={[]} hasConfig={false} printerBusy={false} printerConnected={true} onRetrySale={() => {}} onReprintSale={() => {}} />);
    assert.ok(screen.getByText("Aucune vente enregistrée pour le moment (aucun trajet en cours)."));
  } finally {
    cleanup();
  }
});

test("affiche le numéro de ticket, le montant et le statut de chaque vente", () => {
  try {
    const sales = [
      vente({ numeroTicket: "AB-1234-GN-20261205-0001" }, { status: "SYNCED" }),
      vente({ numeroTicket: "AB-1234-GN-20261205-0002" }, { status: "REJECTED", message: "Tarif incohérent" }),
      vente({ numeroTicket: "AB-1234-GN-20261205-0003" }, { status: "PENDING" }),
    ];
    render(<HistoriqueEcran currentSales={sales} hasConfig={true} printerBusy={false} printerConnected={true} onRetrySale={() => {}} onReprintSale={() => {}} />);
    assert.ok(screen.getByText("AB-1234-GN-20261205-0001"));
    assert.ok(screen.getByText("Synchronisée"));
    assert.ok(screen.getByText("Refusée : Tarif incohérent"));
    assert.ok(screen.getByText("En attente"));
    assert.equal(screen.getAllByText("4 000 GNF").length, 3);
  } finally {
    cleanup();
  }
});

test("le bouton « Réessayer la synchronisation » n'apparaît que sur une vente REJECTED et appelle onRetrySale avec cette vente", () => {
  try {
    const rejetee = vente({}, { status: "REJECTED", message: "Erreur" });
    const enAttente = vente({}, { status: "PENDING" });
    const appelees: StoredSale[] = [];
    render(
      <HistoriqueEcran
        currentSales={[rejetee, enAttente]}
        hasConfig={true}
        printerBusy={false}
        printerConnected={true}
        onRetrySale={(sale) => appelees.push(sale)}
        onReprintSale={() => {}}
      />,
    );
    const boutons = screen.getAllByText("Réessayer la synchronisation");
    assert.equal(boutons.length, 1);
    fireEvent.click(boutons[0]);
    assert.equal(appelees[0]?.data.clientVenteId, rejetee.data.clientVenteId);
  } finally {
    cleanup();
  }
});

test("avertit d'un décalage d'horloge seulement quand le serveur l'a signalé à la synchronisation", () => {
  try {
    const avecDecalage = vente({}, { status: "SYNCED", serverResult: { ecartHorlogeImportant: true, ecartHorlogeMs: 65_000 } });
    render(<HistoriqueEcran currentSales={[avecDecalage]} hasConfig={true} printerBusy={false} printerConnected={true} onRetrySale={() => {}} onReprintSale={() => {}} />);
    assert.ok(screen.getByText("Horloge décalée de 65 s à la synchronisation."));
  } finally {
    cleanup();
  }
  try {
    const sansDecalage = vente({}, { status: "SYNCED" });
    render(<HistoriqueEcran currentSales={[sansDecalage]} hasConfig={true} printerBusy={false} printerConnected={true} onRetrySale={() => {}} onReprintSale={() => {}} />);
    assert.equal(screen.queryByText(/Horloge décalée/), null);
  } finally {
    cleanup();
  }
});

test("le bouton Réimprimer est désactivé si l'imprimante est occupée ou non connectée, et affiche le compteur de doublons", () => {
  try {
    const sansDuplicata = vente();
    render(<HistoriqueEcran currentSales={[sansDuplicata]} hasConfig={true} printerBusy={true} printerConnected={true} onRetrySale={() => {}} onReprintSale={() => {}} />);
    const bouton = screen.getByText(/Réimprimer en DUPLICATA/);
    assert.equal(bouton.closest("button")?.disabled, true);
    assert.equal(bouton.textContent, "Réimprimer en DUPLICATA");
  } finally {
    cleanup();
  }
  try {
    const avecDuplicata = vente({}, { duplicateCount: 2 });
    render(
      <HistoriqueEcran
        currentSales={[avecDuplicata]}
        hasConfig={true}
        printerBusy={false}
        printerConnected={false}
        onRetrySale={() => {}}
        onReprintSale={() => {}}
      />,
    );
    const bouton = screen.getByText(/Réimprimer en DUPLICATA/);
    assert.equal(bouton.textContent, "Réimprimer en DUPLICATA (2)");
    assert.equal(bouton.closest("button")?.disabled, true, "désactivé tant que l'imprimante n'est pas connectée");
  } finally {
    cleanup();
  }
  try {
    const vente1 = vente();
    const appelees: StoredSale[] = [];
    render(
      <HistoriqueEcran
        currentSales={[vente1]}
        hasConfig={true}
        printerBusy={false}
        printerConnected={true}
        onRetrySale={() => {}}
        onReprintSale={(sale) => appelees.push(sale)}
      />,
    );
    const bouton = screen.getByText(/Réimprimer en DUPLICATA/);
    assert.equal(bouton.closest("button")?.disabled, false);
    fireEvent.click(bouton);
    assert.equal(appelees[0]?.data.clientVenteId, vente1.data.clientVenteId);
  } finally {
    cleanup();
  }
});

test("au-delà de 20 ventes, seul un premier lot est affiché, agrandi par le bouton « Afficher ... de plus »", () => {
  try {
    const sales = Array.from({ length: 45 }, (_unused, index) => vente({ numeroTicket: `AB-1234-GN-20261205-${String(index + 1).padStart(4, "0")}` }));
    render(<HistoriqueEcran currentSales={sales} hasConfig={true} printerBusy={false} printerConnected={true} onRetrySale={() => {}} onReprintSale={() => {}} />);
    assert.equal(screen.getAllByText(/AB-1234-GN-20261205-/).length, 20);
    assert.ok(screen.getByText("AB-1234-GN-20261205-0020"));
    assert.equal(screen.queryByText("AB-1234-GN-20261205-0021"), null);

    fireEvent.click(screen.getByText(/Afficher 20 ventes de plus/));
    assert.equal(screen.getAllByText(/AB-1234-GN-20261205-/).length, 40);
    assert.ok(screen.getByText("AB-1234-GN-20261205-0040"));
    assert.equal(screen.queryByText("AB-1234-GN-20261205-0041"), null);

    fireEvent.click(screen.getByText(/Afficher 5 ventes de plus/));
    assert.equal(screen.getAllByText(/AB-1234-GN-20261205-/).length, 45);
    assert.equal(screen.queryByText(/Afficher .* ventes de plus/), null);
  } finally {
    cleanup();
  }
});
