import test from "node:test";
import assert from "node:assert/strict";
import { useState } from "react";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { FormDialog, Field } from "../../features/admin/admin-ui";

// Reproduit le bug signalé : dans un vrai formulaire, onClose est une fonction recréée à chaque
// rendu de l'appelant (onClose={() => { setShow(false); ... }}) — cette ligne JSX fait exactement
// la même chose, une nouvelle closure à chaque rendu de Harness, provoqué ici par chaque frappe.
function Harness() {
  const [value, setValue] = useState("");
  return (
    <FormDialog title="Formulaire de test" onClose={() => {}}>
      <Field label="Premier champ" />
      <Field label="Second champ" value={value} onChange={(event) => setValue(event.target.value)} />
    </FormDialog>
  );
}

test("taper dans un champ qui n'est pas le premier ne fait pas sortir le focus du champ", () => {
  try {
    render(<Harness />);
    const second = screen.getByLabelText("Second champ") as HTMLInputElement;
    second.focus();
    assert.equal(document.activeElement, second);

    // Chaque fireEvent.change déclenche un setState (donc un re-rendu avec un nouveau onClose),
    // comme chaque lettre tapée dans le vrai formulaire de création d'un transporteur.
    for (const partial of ["a", "ab", "abc", "abcd"]) {
      fireEvent.change(second, { target: { value: partial } });
      assert.equal(document.activeElement, second, `le focus doit rester sur le champ après avoir tapé "${partial}"`);
    }
    assert.equal(second.value, "abcd");
  } finally {
    cleanup();
  }
});
