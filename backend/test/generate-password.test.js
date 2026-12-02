// Le mot de passe temporaire généré doit rester au-dessus du minimum accepté par /auth/changer-mot-de-passe
// et exclure les caractères ambigus (0/O, 1/l/I), souvent dictés à l'oral avant le premier changement.
import test from "node:test";
import assert from "node:assert/strict";
import { generatePassword } from "../src/utils/generate-password.js";

test("génère un mot de passe de la longueur demandée, sans caractères ambigus", () => {
  const password = generatePassword();
  assert.equal(password.length, 10);
  assert.ok(!/[0O1lI]/.test(password));
  assert.ok(/^[A-Za-z0-9]+$/.test(password));
});

test("ne génère jamais deux fois exactement le même mot de passe sur un grand échantillon", () => {
  const sample = new Set(Array.from({ length: 200 }, () => generatePassword()));
  assert.equal(sample.size, 200);
});
