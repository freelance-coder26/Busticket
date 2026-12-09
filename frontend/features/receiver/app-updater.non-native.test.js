// Hors app Android (navigateur ordinaire : admin, transporteur...), les deux fonctions ne doivent
// rien faire. Fichier séparé de app-updater.test.js : celui-ci mocke @capacitor/core en natif pour
// tout le processus, incompatible avec le cas "non natif" testé ici (voir
// test/components/LoginPage.native.test.tsx pour la même contrainte).
import assert from "node:assert/strict";
import test from "node:test";
import { confirmerDemarrageApp, verifierMiseAJour } from "./app-updater.js";

test("confirmerDemarrageApp et verifierMiseAJour ne font rien hors app native (ex. admin dans un navigateur)", async () => {
  await assert.doesNotReject(confirmerDemarrageApp());
  await assert.doesNotReject(verifierMiseAJour());
});
