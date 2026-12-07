import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import ReceiverShell from "../../features/receiver/ReceiverShell";

function renderShell(overrides: Partial<Parameters<typeof ReceiverShell>[0]> = {}) {
  const calls = { navigate: [] as string[], sync: 0, signOut: 0 };
  const props = {
    page: "vente" as const,
    onNavigate: (page: string) => { calls.navigate.push(page); },
    receveurLogin: "receveur-1",
    online: true,
    syncing: false,
    unsyncedCount: 0,
    onSync: () => { calls.sync += 1; },
    onSignOut: () => { calls.signOut += 1; },
    children: <p>Contenu</p>,
    ...overrides,
  };
  const result = render(<ReceiverShell {...props} />);
  return { ...result, calls };
}

test("met en évidence la page active et affiche le titre correspondant", () => {
  try {
    renderShell({ page: "historique" });
    assert.ok(screen.getByText("Historique").closest("button")?.className.includes("active"));
    assert.ok(screen.getByText("Vente").closest("button")?.className.includes("active") === false);
    assert.ok(screen.getByRole("heading", { name: "Historique du trajet" }));
  } finally {
    cleanup();
  }
});

test("cliquer sur un élément de navigation appelle onNavigate avec la bonne page", () => {
  try {
    const { calls } = renderShell();
    fireEvent.click(screen.getByText("Journées"));
    assert.deepEqual(calls.navigate, ["journees"]);
  } finally {
    cleanup();
  }
});

test("le badge de ventes non synchronisées n'apparaît que sur Historique, et seulement si > 0", () => {
  try {
    renderShell({ unsyncedCount: 0 });
    assert.equal(screen.queryByText("0"), null);
  } finally {
    cleanup();
  }
  try {
    renderShell({ unsyncedCount: 3 });
    const badge = screen.getByText("3");
    assert.ok(badge.className.includes("dot-badge"));
    assert.ok(badge.closest("button")?.textContent?.includes("Historique"));
  } finally {
    cleanup();
  }
});

test("le libellé de statut combine synchronisation, connexion et ventes en attente", () => {
  try {
    renderShell({ syncing: true });
    assert.ok(screen.getByText("Synchronisation…"));
  } finally {
    cleanup();
  }
  try {
    renderShell({ online: false, unsyncedCount: 2 });
    assert.ok(screen.getByText("Hors ligne · 2 à synchroniser"));
  } finally {
    cleanup();
  }
  try {
    renderShell({ online: true, unsyncedCount: 0 });
    assert.ok(screen.getByText("En ligne"));
  } finally {
    cleanup();
  }
});

test("le bouton de synchronisation est désactivé hors ligne ou pendant une synchronisation, actif sinon", () => {
  try {
    renderShell({ online: false });
    assert.equal(screen.getByText("Hors ligne").closest("button")?.disabled, true);
    cleanup();

    renderShell({ online: true, syncing: true });
    assert.equal(screen.getByText("Synchronisation…").closest("button")?.disabled, true);
    cleanup();

    const third = renderShell({ online: true, syncing: false });
    fireEvent.click(screen.getByText("En ligne"));
    assert.equal(third.calls.sync, 1);
  } finally {
    cleanup();
  }
});

test("se déconnecter appelle onSignOut", () => {
  try {
    const { calls } = renderShell();
    fireEvent.click(screen.getByText("Se déconnecter"));
    assert.equal(calls.signOut, 1);
  } finally {
    cleanup();
  }
});

test("le hamburger ouvre le tiroir (fond + bouton fermer), qui se referme ensuite", () => {
  try {
    const { container } = renderShell();
    assert.equal(container.querySelector(".receiver-shell-backdrop"), null);
    fireEvent.click(screen.getByLabelText("Ouvrir le menu"));
    assert.ok(container.querySelector(".receiver-shell-backdrop"));
    // Deux éléments partagent le label « Fermer le menu » (le bouton dédié et le fond du tiroir) :
    // on cible ici précisément le bouton de fermeture, pas le fond.
    fireEvent.click(container.querySelector(".receiver-shell-close") as Element);
    assert.equal(container.querySelector(".receiver-shell-backdrop"), null);
  } finally {
    cleanup();
  }
});

test("naviguer depuis le tiroir referme aussi le tiroir", () => {
  try {
    const { container } = renderShell();
    fireEvent.click(screen.getByLabelText("Ouvrir le menu"));
    assert.ok(container.querySelector(".receiver-shell-backdrop"));
    // « Vente » apparaît aussi comme titre de page dans la topbar : on cible le bouton de nav précis.
    const nav = container.querySelector(".receiver-shell-nav") as HTMLElement;
    fireEvent.click(within(nav).getByText("Vente"));
    assert.equal(container.querySelector(".receiver-shell-backdrop"), null);
  } finally {
    cleanup();
  }
});

test("affiche le bus et le login du receveur dans l'en-tête", () => {
  try {
    renderShell({ busCode: "AB-1234-GN", receveurLogin: "mamadou" });
    assert.ok(screen.getAllByText("Bus AB-1234-GN · Receveur mamadou").length > 0);
  } finally {
    cleanup();
  }
});
