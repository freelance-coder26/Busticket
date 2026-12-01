import assert from "node:assert/strict";
import test from "node:test";
import { dateAffichageConakry, heureAffichageConakry, jourConakry } from "./jour-conakry.js";

test("jourConakry renvoie AAAAMMJJ, insensible au fuseau de la machine", () => {
  assert.equal(jourConakry("2026-11-30T23:30:00.000Z"), "20261130");
});

test("jourConakry change bien de jour au passage de minuit (Conakry = UTC+0, sans heure d'été)", () => {
  assert.equal(jourConakry("2026-11-30T23:59:59.000Z"), "20261130");
  assert.equal(jourConakry("2026-12-01T00:00:01.000Z"), "20261201");
});

test("dateAffichageConakry et heureAffichageConakry formatent pour l'affichage du ticket", () => {
  assert.equal(dateAffichageConakry("2026-11-30T14:05:00.000Z"), "30/11/2026");
  assert.equal(heureAffichageConakry("2026-11-30T14:05:00.000Z"), "14:05");
});
