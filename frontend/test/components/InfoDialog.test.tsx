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

// Un mot de passe généré n'est jamais réaffiché par le serveur (voir admin-ui.tsx, InfoDialogBody) :
// contrairement aux autres boîtes de dialogue, ni Échap ni un clic en dehors ne doivent la fermer.
test("un mot de passe généré ne se ferme que par le bouton, jamais par Échap ou un clic extérieur", async () => {
  let closed = 0;
  const { container } = render(
    <InfoDialog request={{ message: "Compte créé.", password: "KR7M4TPX9A" }} onClose={() => { closed += 1; }} />,
  );
  try {
    const overlay = container.querySelector(".detail-overlay");
    assert.ok(overlay);
    fireEvent.click(overlay as Element);
    const dialog = screen.getByRole("alertdialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    assert.equal(closed, 0);

    fireEvent.click(screen.getByText("J’ai noté"));
    assert.equal(closed, 1);
  } finally {
    cleanup();
  }
});

test("sans mot de passe, Échap et le clic extérieur ferment normalement la fenêtre", async () => {
  let closed = 0;
  const { container } = render(
    <InfoDialog request={{ message: "Transporteur modifié." }} onClose={() => { closed += 1; }} />,
  );
  try {
    const dialog = screen.getByRole("alertdialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    assert.equal(closed, 1);

    const overlay = container.querySelector(".detail-overlay");
    fireEvent.click(overlay as Element);
    assert.equal(closed, 2);
  } finally {
    cleanup();
  }
});
