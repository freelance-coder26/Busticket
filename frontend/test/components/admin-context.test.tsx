import test from "node:test";
import assert from "node:assert/strict";
import { render, cleanup } from "@testing-library/react";
import { AdminProvider, useAdminContext } from "../../features/admin/admin-context";
import type { AdminFeaturePagesProps } from "../../features/admin/AdminFeaturePages";

function Lecteur({ onValue }: { onValue: (value: AdminFeaturePagesProps) => void }) {
  onValue(useAdminContext());
  return null;
}

test("useAdminContext lève une erreur explicite hors d'un AdminProvider", () => {
  // React affiche aussi l'erreur sur console.error avant de la relancer : on l'avale ici pour ne pas
  // polluer la sortie du test, le but est seulement de vérifier qu'elle est bien levée.
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    assert.throws(
      () => render(<Lecteur onValue={() => {}} />),
      /useAdminContext doit être utilisé à l'intérieur d'un AdminProvider/,
    );
  } finally {
    console.error = originalConsoleError;
    cleanup();
  }
});

test("AdminProvider fournit exactement la valeur passée aux composants qui appellent useAdminContext", () => {
  const value = { page: "bus", loading: false } as unknown as AdminFeaturePagesProps;
  let recue: AdminFeaturePagesProps | null = null;
  try {
    render(
      <AdminProvider value={value}>
        <Lecteur onValue={(v) => { recue = v; }} />
      </AdminProvider>,
    );
    assert.equal(recue, value);
  } finally {
    cleanup();
  }
});
