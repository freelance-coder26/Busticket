import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

async function chargerPage(t: import("node:test").TestContext) {
  t.mock.module("next/navigation", {
    namedExports: { useRouter: () => ({ push: () => {}, replace: () => {} }) },
  });
  const { setSession } = await import("../../services/api.js");
  setSession({
    utilisateur: { id: "u1", nom: "Mamadou", login: "mamadou", role: "RECEVEUR", transporteurId: "t1", doitChangerMotDePasse: true },
    accessToken: "token-test",
  });
  const { default: ChangerMotDePassePage } = await import("../../app/changer-mot-de-passe/page");
  return ChangerMotDePassePage;
}

test("refuse un nouveau mot de passe identique à l'actuel, sans appeler le serveur", async (t) => {
  const ChangerMotDePassePage = await chargerPage(t);
  const originalFetch = globalThis.fetch;
  let appelReseau = false;
  globalThis.fetch = (() => { appelReseau = true; throw new Error("ne devrait jamais être appelé"); }) as unknown as typeof fetch;
  try {
    render(<ChangerMotDePassePage />);
    await waitFor(() => assert.ok(screen.getByLabelText("Mot de passe actuel")));

    fireEvent.change(screen.getByLabelText("Mot de passe actuel"), { target: { value: "memeMotDePasse1" } });
    fireEvent.change(screen.getByLabelText(/Nouveau mot de passe/), { target: { value: "memeMotDePasse1" } });
    fireEvent.change(screen.getByLabelText("Confirmer le nouveau mot de passe"), { target: { value: "memeMotDePasse1" } });
    fireEvent.click(screen.getByRole("button", { name: "Changer le mot de passe" }));

    assert.ok(screen.getByRole("alert").textContent?.includes("doit être différent de l’actuel"));
    assert.equal(appelReseau, false);
  } finally {
    globalThis.fetch = originalFetch;
    cleanup();
  }
});

test("le bouton œil affiche/masque chaque mot de passe indépendamment", async (t) => {
  const ChangerMotDePassePage = await chargerPage(t);
  try {
    render(<ChangerMotDePassePage />);
    await waitFor(() => assert.ok(screen.getByLabelText("Mot de passe actuel")));

    const actuel = screen.getByLabelText("Mot de passe actuel") as HTMLInputElement;
    const nouveau = screen.getByLabelText(/Nouveau mot de passe/) as HTMLInputElement;
    assert.equal(actuel.type, "password");
    assert.equal(nouveau.type, "password");

    fireEvent.click(screen.getAllByLabelText("Afficher le mot de passe")[0]);
    assert.equal(actuel.type, "text");
    assert.equal(nouveau.type, "password");
  } finally {
    cleanup();
  }
});
