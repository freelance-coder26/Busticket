// Cette matrice vérifie les permissions par défaut sans dépendre des contrôles d'affichage du futur frontend.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

// config/business.js valide JWT_ACCESS_SECRET dès son chargement (voir ce fichier) : sans rapport avec
// ce que ce test vérifie (PERMISSIONS), mais l'import dynamique après ce réglage reste la même
// convention que les autres tests qui chargent app.js (voir resources.test.js, auth-lockout.test.js…).
process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const { PERMISSIONS } = await import("../src/config/business.js");

test("les rôles de gestionnaire et de receveur restent limités", () => {
  assert.deepEqual(PERMISSIONS.tarifs, ["TRANSPORTEUR"]);
  assert.deepEqual(PERMISSIONS.ventesAnnulation, ["TRANSPORTEUR"]);
  assert.equal(PERMISSIONS.rapports.includes("GESTIONNAIRE"), false);
  assert.equal(PERMISSIONS.ventesLecture.includes("RECEVEUR"), true);
  assert.equal(PERMISSIONS.ventesLecture.includes("CONTROLEUR"), true);
});
