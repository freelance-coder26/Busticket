import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import DashboardTransporteur from "../../features/admin/dashboard/DashboardTransporteur";
import type { DashboardData } from "../../features/admin/types";

const originalFetch = globalThis.fetch;

function jsonResponse(payload: unknown) {
  return Promise.resolve({ status: 200, ok: true, json: async () => payload } as Response);
}

function restoreFetch() {
  globalThis.fetch = originalFetch;
}

const dashboard: DashboardData = {
  transporteur: { nom: "Sylla Transport" },
  dateServeur: "2026-12-03T10:07:00.000Z",
  derniereSynchroAt: new Date(Date.now() - 10 * 60_000).toISOString(),
  kpis: {
    busActifs: 24, totalBus: 26,
    receveursEnService: 18, totalReceveurs: 22,
    recettesDuJourGnf: 8500000, recettesVariationPct: 2,
    ticketsVendusDuJour: 2480, prixMoyenGnf: 3427,
  },
  evolutionRecettes: [
    { cle: "2026-11-27", recettesGnf: 7200000 },
    { cle: "2026-12-03", recettesGnf: 8500000 },
  ],
  topBus: [{ code: "C07", nom: "AB-1234-GN", tickets: 178, recettesGnf: 612000 }],
  repartitionRecettes: [{ ligne: "36 - Kaloum", recettesGnf: 2890000, pourcentage: 34 }],
  activiteRecente: [
    { type: "TRAJET_CLOTURE", at: new Date().toISOString(), busCode: "C07", ligneNom: "36 - Kaloum", receveur: "Mamadou Diallo", ecartGnf: 0 },
    { type: "ECART_CONSTATE", at: new Date().toISOString(), busCode: "C12", ligneNom: "12 - Madina", receveur: "Ibrahima Camara", ecartGnf: -4000 },
  ],
  periode: 7,
};

test("affiche la salutation, les KPI du jour et les libellés d'écart", async () => {
  globalThis.fetch = (() => jsonResponse(dashboard)) as unknown as typeof fetch;
  try {
    render(<DashboardTransporteur role="TRANSPORTEUR" onNavigate={() => {}} />);
    await waitFor(() => assert.ok(screen.getByText("Bonjour, Sylla Transport")));
    assert.ok(screen.getByText("24"));
    assert.ok(screen.getByText(/8\s?500\s?000\s?GNF/));
    assert.ok(screen.getByText(/Dernière synchro/));
    assert.ok(screen.getByText(/écart 0/));
    assert.ok(screen.getByText(/écart -?4\s?000|écart −4\s?000/));
  } finally {
    cleanup();
    restoreFetch();
  }
});

test("les actions rapides naviguent vers les pages correspondantes", async () => {
  globalThis.fetch = (() => jsonResponse(dashboard)) as unknown as typeof fetch;
  const navigations: Array<[string, string | undefined]> = [];
  try {
    render(<DashboardTransporteur role="TRANSPORTEUR" onNavigate={(page, onglet) => navigations.push([page, onglet])} />);
    await waitFor(() => assert.ok(screen.getByText("Ajouter un receveur")));
    fireEvent.click(screen.getByText("Ajouter un receveur"));
    assert.deepEqual(navigations.at(-1), ["equipe", "receveurs"]);
    fireEvent.click(screen.getByRole("button", { name: "Tickets vendus" }));
    assert.deepEqual(navigations.at(-1), ["ventes", undefined]);
  } finally {
    cleanup();
    restoreFetch();
  }
});

test("un contrôleur ne voit pas les actions réservées au transporteur", async () => {
  globalThis.fetch = (() => jsonResponse(dashboard)) as unknown as typeof fetch;
  try {
    render(<DashboardTransporteur role="CONTROLEUR" onNavigate={() => {}} />);
    await waitFor(() => assert.ok(screen.getByText("Rapport du jour")));
    assert.equal(screen.queryByText("+ Ajouter un bus"), null);
    assert.equal(screen.queryByText("Ajouter un receveur"), null);
  } finally {
    cleanup();
    restoreFetch();
  }
});
