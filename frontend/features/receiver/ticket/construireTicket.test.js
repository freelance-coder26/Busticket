import assert from "node:assert/strict";
import test from "node:test";
import { COLONNES, construireTicket } from "./construireTicket.js";

const base = {
  transporteurNom: "Transporteur Démo Conakry",
  busCode: "BUS-1",
  numeroTicket: "BUS-1-20261130-0001",
  jour: "20261130",
  compteur: "0001",
  ligneNom: "36",
  terminus: "Kaloum",
  troncons: 3,
  tarifUnitaireGnf: 2000,
  montantGnf: 6000,
  dateAffichage: "30/11/2026",
  heureAffichage: "14:05",
  receveurCode: "D1",
};

function toutesLesLignes(ticket) {
  return [
    ...ticket.lignesEnTete,
    ...ticket.lignesTicketNumero,
    ticket.ligneDate,
    ticket.ligneHeure,
    ticket.ligneTrajet,
    ticket.ligneTroncons,
    ticket.total.label,
    ticket.total.montant,
    ...ticket.piedDroite,
    ...(ticket.ligneDuplicata ? [ticket.ligneDuplicata] : []),
  ];
}

test("COLONNES vaut bien 28 (344 points de zone utile / 12 points par colonne)", () => {
  assert.equal(COLONNES, 28);
});

test("aucune ligne ne dépasse 28 colonnes, même avec des noms très longs", () => {
  const ticket = construireTicket({
    ...base,
    transporteurNom: "Un Transporteur Avec Un Nom Vraiment Beaucoup Trop Long Pour Une Seule Ligne",
    ligneNom: "Ligne Avec Un Nom Très Long",
    terminus: "Un Terminus Également Très Long",
  });
  for (const ligne of toutesLesLignes(ticket)) {
    assert.ok(ligne.length <= COLONNES, `« ${ligne} » dépasse ${COLONNES} colonnes (${ligne.length})`);
  }
});

test("le numéro de ticket n'est jamais tronqué, même long : il est enveloppé sur plusieurs lignes", () => {
  const numero = "UN-CODE-BUS-TRES-LONG-20261130-0001";
  const ticket = construireTicket({ ...base, numeroTicket: numero });
  const recompose = ticket.lignesTicketNumero.join("").replace("TICKET N°", "");
  assert.equal(recompose, numero);
  for (const ligne of ticket.lignesTicketNumero) assert.ok(ligne.length <= COLONNES);
});

test("la ligne Trajet: respecte la règle des 20 caractères pour « ligne - terminus »", () => {
  const ticket = construireTicket({
    ...base,
    ligneNom: "Ligne Avec Un Nom Vraiment Trop Long",
    terminus: "Terminus Lui Aussi Trop Long",
  });
  assert.ok(ticket.ligneTrajet.startsWith("Trajet: "));
  assert.equal(ticket.ligneTrajet.length, "Trajet: ".length + 20);
});

test("le montant total est tronçons × tarif unitaire, formaté avec un espace comme séparateur de milliers", () => {
  const ticket = construireTicket(base);
  assert.equal(ticket.total.montant, "6 000 GNF");
});

test("refuse un montant incohérent avec tronçons × tarif unitaire", () => {
  assert.throws(() => construireTicket({ ...base, montantGnf: 9999 }), /tronçons × tarif/);
});

test("le QR encode bus, jour, compteur, ligne et montant, sans donnée personnelle", () => {
  const ticket = construireTicket(base);
  assert.equal(ticket.qrPayload, "MGB|BUS-1|20261130|0001|L36|6000");
  assert.ok(!ticket.qrPayload.toLowerCase().includes("receveur"));
});

test("un ticket normal n'a pas de mention duplicata", () => {
  const ticket = construireTicket(base);
  assert.equal(ticket.duplicata, false);
  assert.equal(ticket.ligneDuplicata, null);
});

test("un ticket réimprimé porte la mention DUPLICATA et son compteur de réimpressions", () => {
  const ticket = construireTicket({ ...base, duplicata: true, duplicataCount: 2 });
  assert.match(ticket.ligneDuplicata, /DUPLICATA/);
  assert.match(ticket.ligneDuplicata, /2/);
});
