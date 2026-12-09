// Cette matrice vérifie les permissions par défaut sans dépendre des contrôles d'affichage du futur frontend.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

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

// Ce qui précède ne vérifie que la forme de PERMISSIONS, jamais qu'une route l'utilise vraiment : une
// clé renommée des deux côtés en même temps, ou une permission ajoutée puis jamais branchée, passerait
// inaperçue. Les deux tests suivants relisent le code source réel des routes (pas une liste recopiée à
// la main, qui dériverait silencieusement) pour confirmer le câblage effectif.
const routesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/routes");
const AUTHORIZE_CALL_REGEX = /authorize\(\s*["']([^"']+)["']\s*\)/g;

function permissionsUtiliseesDansLesRoutes() {
  const utilisees = new Set();
  for (const fichier of readdirSync(routesDir)) {
    if (!fichier.endsWith(".js")) continue;
    const source = readFileSync(path.join(routesDir, fichier), "utf8");
    for (const match of source.matchAll(AUTHORIZE_CALL_REGEX)) utilisees.add(match[1]);
  }
  return utilisees;
}

test("chaque authorize(...) des routes référence une permission déclarée dans PERMISSIONS", () => {
  const utilisees = permissionsUtiliseesDansLesRoutes();
  assert.ok(utilisees.size > 0, "aucun authorize(...) détecté : le regex ou le chemin des routes a dû changer.");
  const declarees = new Set(Object.keys(PERMISSIONS));
  for (const cle of utilisees) {
    assert.ok(declarees.has(cle), `authorize("${cle}") référence une permission absente de PERMISSIONS (faute de frappe ou permission renommée ?).`);
  }
});

test("chaque permission déclarée est câblée à au moins une route (pas de déclaration orpheline)", () => {
  const utilisees = permissionsUtiliseesDansLesRoutes();
  for (const cle of Object.keys(PERMISSIONS)) {
    assert.ok(utilisees.has(cle), `PERMISSIONS.${cle} n'est référencée par aucun authorize(...) dans src/routes/ : permission jamais câblée, ou route supprimée sans nettoyer sa déclaration.`);
  }
});
