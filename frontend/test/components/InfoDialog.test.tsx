import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { InfoDialog } from "../../features/admin/admin-ui";

// Fenêtre « Compte créé / mot de passe réinitialisé » (section 3 du cahier des charges) : le mot de
// passe généré doit être affiché groupé par blocs de 5 caractères, avec un bouton Copier, plutôt que
// noyé dans une phrase comme avant (voir admin-ui.tsx, InfoDialogBody).
test("affiche le mot de passe généré groupé par blocs de 5 et propose de le copier", async () => {
  const written: string[] = [];
  Object.defineProperty(window.navigator, "clipboard", {
    value: { writeText: async (value: string) => { written.push(value); } },
    configurable: true,
  });

  try {
    render(<InfoDialog request={{ message: "Compte créé.", password: "KR7M4TPX9A" }} onClose={() => {}} />);
    assert.ok(screen.getByText("Compte créé."));
    assert.ok(screen.getByText("KR7M4-TPX9A"));
    assert.ok(screen.getByText("À communiquer à la personne, il ne sera plus affiché."));

    fireEvent.click(screen.getByText("Copier"));
    await waitFor(() => assert.ok(screen.getByText("Copié !")));
    assert.deepEqual(written, ["KR7M4TPX9A"]);
  } finally {
    cleanup();
  }
});

test("sans mot de passe, la fenêtre reste un simple message (pas de bouton Copier)", async () => {
  try {
    render(<InfoDialog request={{ message: "Transporteur modifié." }} onClose={() => {}} />);
    assert.ok(screen.getByText("Transporteur modifié."));
    assert.equal(screen.queryByText("Copier"), null);
  } finally {
    cleanup();
  }
});
