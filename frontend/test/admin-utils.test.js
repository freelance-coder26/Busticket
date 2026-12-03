import test from "node:test";
import assert from "node:assert/strict";
import { calculateFare } from "../../shared/fare.js";
import {
  formatGnf,
  navForRole,
  ongletsEquipePourRole,
  pagesForRole,
  simulateFare,
  translateApiError,
  validateCancellationReason,
  validateStops,
} from "../../shared/admin-utils.js";

const stops = [
  { id: "a", nom: "Km 36", position: 0 },
  { id: "b", nom: "Kaloum", position: 7 },
];

test("formate les montants GNF sans décimales", () => {
  assert.equal(formatGnf(2000000), "2 000 000 GNF");
});

test("valide les noms, positions entières et l'ordre des repères", () => {
  assert.deepEqual(validateStops(stops), []);
  assert.ok(validateStops([{ nom: "", position: 0 }]).some((error) => error.includes("deux repères")));
  assert.ok(validateStops([
    { nom: "Départ", position: 0 },
    { nom: "Arrivée", position: 0 },
  ]).some((error) => error.includes("strictement croissantes")));
  assert.ok(validateStops([
    { nom: "Départ", position: "x" },
    { nom: "Arrivée", position: 1 },
  ]).some((error) => error.includes("entier")));
});

test("le simulateur délègue au calculateur partagé existant", () => {
  const input = {
    stops,
    boardingStopId: "a",
    destinationStopId: "b",
    direction: "ALLER",
    unitFareGnf: 2500,
  };
  assert.deepEqual(simulateFare(input), calculateFare(input));
  assert.equal(simulateFare(input).amountGnf, 17500);
  assert.throws(() => simulateFare({ ...input, destinationStopId: "a" }), /différentes/);
});

test("les menus affichent uniquement les pages autorisées pour chaque rôle", () => {
  assert.deepEqual(pagesForRole("ADMIN_PLATEFORME").map(({ id }) => id), ["plateforme", "transporteurs"]);
  assert.ok(pagesForRole("GESTIONNAIRE").some(({ id }) => id === "bus"));
  assert.equal(pagesForRole("GESTIONNAIRE").some(({ id }) => id === "appareils"), false);
  assert.deepEqual(pagesForRole("RECEVEUR"), []);
});

test("la navigation regroupe les pages liées sans changer les droits par rôle", () => {
  const transporteurNav = navForRole("TRANSPORTEUR");
  assert.deepEqual(transporteurNav.map(({ id }) => id), ["dashboard", "reseau", "equipe", "activite"]);
  assert.deepEqual(transporteurNav.find((entry) => entry.id === "reseau").pages.map(({ id }) => id), ["bus", "lignes"]);
  // "Comptes" (id "utilisateurs") a été remplacée par "Équipe" (id "equipe", à onglets) : même
  // emplacement dans le groupe, à côté d'Appareils qui ne change pas.
  assert.deepEqual(transporteurNav.find((entry) => entry.id === "equipe").pages.map(({ id }) => id), ["equipe", "appareils"]);
  assert.deepEqual(transporteurNav.find((entry) => entry.id === "activite").pages.map(({ id }) => id), ["services", "ventes", "tarifs", "analyse", "journees", "audit"]);

  // Le gestionnaire n'a ni tableau de bord, ni appareils, ni tarifs, ni audit : les groupes ne doivent
  // contenir que ce à quoi il a droit, jamais la liste complète du transporteur.
  const gestionnaireNav = navForRole("GESTIONNAIRE");
  assert.deepEqual(gestionnaireNav.map(({ id }) => id), ["reseau", "equipe", "activite"]);
  assert.deepEqual(gestionnaireNav.find((entry) => entry.id === "equipe").pages.map(({ id }) => id), ["equipe"]);
  assert.deepEqual(gestionnaireNav.find((entry) => entry.id === "activite").pages.map(({ id }) => id), ["services", "ventes", "journees"]);

  const controleurNav = navForRole("CONTROLEUR");
  assert.deepEqual(controleurNav.map(({ id }) => id), ["dashboard", "activite"]);
  assert.deepEqual(controleurNav.find((entry) => entry.id === "activite").pages.map(({ id }) => id), ["ventes", "analyse", "journees"]);

  assert.deepEqual(navForRole("RECEVEUR"), []);

  // L'espace plateforme a deux pages autonomes (pas de groupe) : Vue d'ensemble et Transporteurs.
  const plateformeNav = navForRole("ADMIN_PLATEFORME");
  assert.deepEqual(plateformeNav.map(({ id }) => id), ["plateforme", "transporteurs"]);
  assert.ok(plateformeNav.every((entry) => entry.kind === "page"));
});

test("les onglets de la page Équipe dépendent du rôle, sans ajouter de nouveau rôle", () => {
  assert.deepEqual(ongletsEquipePourRole("TRANSPORTEUR"), ["chauffeurs", "receveurs", "gestionnaires", "controleurs"]);
  assert.deepEqual(ongletsEquipePourRole("GESTIONNAIRE"), ["chauffeurs", "receveurs"]);
  assert.deepEqual(ongletsEquipePourRole("RECEVEUR"), []);
});

test("traduit les erreurs de l'API en français", () => {
  assert.equal(translateApiError("DROITS_INSUFFISANTS"), "Vous n’avez pas les droits nécessaires pour cette action.");
});

test("refuse l'annulation sans motif ou avec un motif trop court", () => {
  assert.notEqual(validateCancellationReason(""), null);
  assert.notEqual(validateCancellationReason("  "), null);
  assert.notEqual(validateCancellationReason("ok"), null);
  assert.equal(validateCancellationReason("Erreur de saisie"), null);
});
