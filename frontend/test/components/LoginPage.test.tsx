import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

// L'app receveur (Capacitor) partage l'écran de connexion avec le web (décision retenue : pas d'écran
// séparé), mais doit masquer ce qui ne s'applique pas à elle (voir LoginPage.native.test.tsx, dans un
// fichier séparé : @capacitor/core n'est mocké qu'une fois par processus, le module ne peut donc pas
// être réévalué avec une valeur différente dans le même fichier de test).

test("écran de connexion web : case « Rester connecté » et mentions receveur/administrateur visibles", async (t) => {
  t.mock.module("next/navigation", {
    namedExports: { useRouter: () => ({ push: () => {}, replace: () => {} }) },
  });
  t.mock.module("@capacitor/core", {
    namedExports: { Capacitor: { isNativePlatform: () => false } },
  });
  const { default: LoginPage } = await import("../../app/page");

  window.localStorage.clear();
  try {
    render(<LoginPage />);
    await waitFor(() => assert.ok(screen.queryByLabelText("Identifiant ou e-mail")));
    assert.ok(screen.getByText("Rester connecté"));
    assert.ok(screen.getByText("Vous êtes receveur ?"));
    fireEvent.click(screen.getByText("Mot de passe oublié ?"));
    assert.ok(screen.getByText(/l’administrateur Magbana peut réinitialiser/));
  } finally {
    cleanup();
  }
});
