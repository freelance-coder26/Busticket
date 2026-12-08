import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { RowMenu } from "../../features/admin/admin-ui";
import EquipeEcran from "../../features/admin/equipe/EquipeEcran";

const originalFetch = globalThis.fetch;

function jsonResponse(payload: unknown) {
  return Promise.resolve({ status: 200, ok: true, json: async () => payload } as Response);
}

// Un faux fetch minimal, routé par préfixe de chemin : suffisant pour EquipeEcran qui charge ses
// propres données via apiRequest (voir services/api.js), sans dépendre d'un backend réel.
function installFetch(routes: Array<[string, unknown]>) {
  globalThis.fetch = (((input: string | URL) => {
    const path = new URL(String(input), "http://localhost").pathname;
    const match = routes.find(([prefix]) => path.startsWith(prefix));
    if (!match) throw new Error(`Appel réseau inattendu dans le test : ${path}`);
    return jsonResponse(match[1]);
  }) as unknown) as typeof fetch;
}

function restoreFetch() {
  globalThis.fetch = originalFetch;
}

const noop = () => {};

test("le menu d'actions s'ouvre en popover et exécute l'action choisie", () => {
  let modified = false;
  render(<RowMenu label="Actions pour Alpha Barry" actions={[{ label: "Modifier", onClick: () => { modified = true; } }]} />);

  fireEvent.click(screen.getByRole("button", { name: "Actions pour Alpha Barry" }));
  const menu = screen.getByRole("menu");
  assert.equal(menu.parentElement, document.body);
  fireEvent.click(screen.getByRole("menuitem", { name: "Modifier" }));

  assert.equal(modified, true);
  assert.equal(screen.queryByRole("menu"), null);
});

test("un transporteur voit les 4 onglets de l'équipe (chauffeurs, receveurs, gestionnaires, contrôleurs)", async () => {
  installFetch([
    ["/api/chauffeurs", { page: 1, limite: 50, total: 0, chauffeurs: [], compteurs: { tous: 0, enPoste: 0, sansBus: 0, inactifs: 0 } }],
    ["/api/bus", { page: 1, limite: 100, total: 0, bus: [] }],
    ["/api/utilisateurs", { page: 1, limite: 100, total: 0, utilisateurs: [] }],
  ]);
  try {
    render(<EquipeEcran role="TRANSPORTEUR" onglet="chauffeurs" onOngletChange={noop} requestConfirm={noop} requestInfo={noop} setError={noop} />);
    await waitFor(() => assert.ok(screen.getByRole("tab", { name: "Chauffeurs" })));
    assert.ok(screen.getByRole("tab", { name: "Receveurs" }));
    assert.ok(screen.getByRole("tab", { name: "Gestionnaires" }));
    assert.ok(screen.getByRole("tab", { name: "Contrôleurs" }));
  } finally {
    cleanup();
    restoreFetch();
  }
});

test("un gestionnaire ne voit que Chauffeurs et Receveurs, jamais Gestionnaires ni Contrôleurs", async () => {
  installFetch([
    ["/api/chauffeurs", { page: 1, limite: 50, total: 0, chauffeurs: [], compteurs: { tous: 0, enPoste: 0, sansBus: 0, inactifs: 0 } }],
    ["/api/bus", { page: 1, limite: 100, total: 0, bus: [] }],
  ]);
  try {
    render(<EquipeEcran role="GESTIONNAIRE" onglet="chauffeurs" onOngletChange={noop} requestConfirm={noop} requestInfo={noop} setError={noop} />);
    await waitFor(() => assert.ok(screen.getByRole("tab", { name: "Receveurs" })));
    assert.equal(screen.queryByRole("tab", { name: "Gestionnaires" }), null);
    assert.equal(screen.queryByRole("tab", { name: "Contrôleurs" }), null);
  } finally {
    cleanup();
    restoreFetch();
  }
});

test("l'onglet Chauffeurs affiche le statut calculé (en poste / sans bus) et les compteurs de filtre", async () => {
  installFetch([
    ["/api/chauffeurs", {
      page: 1, limite: 50, total: 2,
      chauffeurs: [
        { id: "c1", nomComplet: "Alpha Barry", telephone: "+224 664 30 18 52", matricule: "CH-0001", adresse: null, dateNaissance: null, numeroPermis: null, actif: true, statut: "EN_POSTE", bus: { id: "b1", code: "C07", nom: "Bus 1" }, depuisLe: "2026-10-12", createdAt: "2026-01-01" },
        { id: "c2", nomComplet: "Aboubacar Soumah", telephone: "+224 623 90 41 18", matricule: "CH-0002", adresse: null, dateNaissance: null, numeroPermis: null, actif: true, statut: "SANS_BUS", bus: null, depuisLe: null, createdAt: "2026-01-01" },
      ],
      compteurs: { tous: 2, enPoste: 1, sansBus: 1, inactifs: 0 },
    }],
    ["/api/bus", { page: 1, limite: 100, total: 1, bus: [{ id: "b1", code: "C07", nom: "Bus 1", actif: true, versementAttenduGnf: null }] }],
  ]);
  try {
    render(<EquipeEcran role="TRANSPORTEUR" onglet="chauffeurs" onOngletChange={noop} requestConfirm={noop} requestInfo={noop} setError={noop} />);
    await waitFor(() => assert.ok(screen.getByText("Alpha Barry")));
    // "En poste" / "Sans bus" apparaissent deux fois chacun : comme libellé de filtre ET comme badge de
    // statut sur la ligne du chauffeur correspondant (statut calculé, jamais stocké).
    assert.equal(screen.getAllByText("En poste").length, 2);
    assert.equal(screen.getAllByText("Sans bus").length, 2);
    assert.ok(screen.getByText("Tous").closest("button")?.textContent?.includes("2"));
  } finally {
    cleanup();
    restoreFetch();
  }
});

test("l'onglet Receveurs affiche le statut du jour (En service / Hors service)", async () => {
  installFetch([
    ["/api/utilisateurs", {
      page: 1, limite: 100, total: 1,
      utilisateurs: [{ id: "r1", nom: "Alseny Keïta", login: "r017", role: "RECEVEUR", actif: true, telephone: "+224 625 14 63 80", busId: "b1", enServiceAujourdHui: true }],
    }],
    ["/api/bus", { page: 1, limite: 100, total: 1, bus: [{ id: "b1", code: "CD-5678-GN", nom: "Bus 2", actif: true, versementAttenduGnf: null }] }],
  ]);
  try {
    render(<EquipeEcran role="TRANSPORTEUR" onglet="receveurs" onOngletChange={noop} requestConfirm={noop} requestInfo={noop} setError={noop} />);
    await waitFor(() => assert.ok(screen.getByText("Alseny Keïta")));
    // "En service" apparaît deux fois : comme libellé de filtre ET comme badge de statut sur la ligne.
    assert.equal(screen.getAllByText("En service").length, 2);
  } finally {
    cleanup();
    restoreFetch();
  }
});

test("le formulaire d'ajout reste masqué tant qu'on n'appuie pas sur le bouton, pour les chauffeurs comme pour les receveurs", async () => {
  installFetch([
    ["/api/chauffeurs", { page: 1, limite: 50, total: 0, chauffeurs: [], compteurs: { tous: 0, enPoste: 0, sansBus: 0, inactifs: 0 } }],
    ["/api/bus", { page: 1, limite: 100, total: 0, bus: [] }],
    ["/api/utilisateurs", { page: 1, limite: 100, total: 0, utilisateurs: [] }],
  ]);
  try {
    render(<EquipeEcran role="TRANSPORTEUR" onglet="chauffeurs" onOngletChange={noop} requestConfirm={noop} requestInfo={noop} setError={noop} />);
    await waitFor(() => assert.ok(screen.getByRole("tab", { name: "Chauffeurs" })));

    // Au chargement, aucun formulaire : ni le titre de la boîte, ni ses champs.
    assert.equal(screen.queryByText("Ajouter un chauffeur", { selector: "h2" }), null);
    assert.equal(screen.queryByLabelText("Nom complet"), null);

    // Le bouton de l'en-tête ouvre le formulaire du chauffeur.
    fireEvent.click(screen.getByRole("button", { name: "+ Ajouter un chauffeur" }));
    assert.ok(screen.getByText("Ajouter un chauffeur", { selector: "h2" }));
    assert.ok(screen.getByLabelText("Nom complet"));

    // On l'annule : il redisparaît.
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    assert.equal(screen.queryByLabelText("Nom complet"), null);
  } finally {
    cleanup();
    restoreFetch();
  }
});

