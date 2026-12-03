import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

// Séparé de LoginPage.test.tsx : @capacitor/core n'est mocké qu'une seule fois par processus de test
// (node:test isole chaque fichier dans son propre processus, mais pas les tests d'un même fichier),
// donc une valeur différente de Capacitor.isNativePlatform() exige un fichier à part.
test("écran de connexion dans l'app receveur : pas de case « Rester connecté », aide vers le transporteur", async (t) => {
  t.mock.module("next/navigation", {
    namedExports: { useRouter: () => ({ push: () => {}, replace: () => {} }) },
  });
  t.mock.module("@capacitor/core", {
    namedExports: { Capacitor: { isNativePlatform: () => true } },
  });
  const { default: LoginPage } = await import("../../app/page");

  window.localStorage.clear();
  try {
    render(<LoginPage />);
    await waitFor(() => assert.ok(screen.queryByLabelText("Identifiant")));
    assert.equal(screen.queryByText("Rester connecté"), null);
    assert.equal(screen.queryByText("Vous êtes receveur ?"), null);
    assert.equal(screen.queryByText(/Pas encore d’accès/), null);
    fireEvent.click(screen.getByText("Mot de passe oublié ?"));
    assert.ok(screen.getByText(/Contactez votre transporteur/));
  } finally {
    cleanup();
  }
});
