// Teste MemoryReceiverStore (utilisé hors application native, et comme modèle de référence du
// comportement attendu de SqliteReceiverStore, qui applique exactement la même logique mais appuyée
// sur de vraies transactions SQLite — non testable ici faute de plugin natif en environnement Node).
// Couvre les exigences « Qualité » du cahier des charges sur la numérotation et la vente hors ligne :
// unicité, atomicité, changement de jour, et protection contre un double appui.
import assert from "node:assert/strict";
import test from "node:test";
import { MemoryReceiverStore } from "./memory-receiver-store.js";

const JOUR_1 = "2026-11-30T23:30:00Z"; // 23h30 à Conakry (UTC+0 toute l'année) : encore le 30/11.
const JOUR_2 = "2026-12-01T00:05:00Z"; // 00h05 : jour suivant, le compteur doit repartir à 0001.

function venteDeBase(overrides = {}) {
  return {
    clientVenteId: globalThis.crypto.randomUUID(),
    serviceId: "service-1",
    appareilId: "appareil-1",
    busCode: "AB-1234-GN",
    prefixeAppareil: "D1",
    troncons: 3,
    prixUnitaireGnf: 2000,
    montantGnf: 6000,
    vendueAtClient: JOUR_1,
    ...overrides,
  };
}

test("peekNextTicketNumber est un aperçu rejouable : il ne consomme jamais le compteur", () => {
  const store = new MemoryReceiverStore();
  const premierApercu = store.peekNextTicketNumber("AB-1234-GN", "D1", JOUR_1);
  const secondApercu = store.peekNextTicketNumber("AB-1234-GN", "D1", JOUR_1);
  assert.equal(premierApercu.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.deepEqual(premierApercu, secondApercu);
});

test("createSale incrémente le compteur de façon unique, par bus et par jour", async () => {
  const store = new MemoryReceiverStore();
  const premiere = await store.createSale(venteDeBase());
  const deuxieme = await store.createSale(venteDeBase());
  const troisieme = await store.createSale(venteDeBase());
  assert.equal(premiere.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(deuxieme.data.numeroTicket, "AB-1234-GN-D1-20261130-0002");
  assert.equal(troisieme.data.numeroTicket, "AB-1234-GN-D1-20261130-0003");
});

test("le compteur repart à 0001 pour un nouveau jour, même bus", async () => {
  const store = new MemoryReceiverStore();
  const veille = await store.createSale(venteDeBase({ vendueAtClient: JOUR_1 }));
  const lendemain = await store.createSale(venteDeBase({ vendueAtClient: JOUR_2 }));
  assert.equal(veille.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(lendemain.data.numeroTicket, "AB-1234-GN-D1-20261201-0001");
});

test("deux bus distincts ont des compteurs indépendants le même jour", async () => {
  const store = new MemoryReceiverStore();
  const busA = await store.createSale(venteDeBase({ busCode: "AB-1111-GN" }));
  const busB = await store.createSale(venteDeBase({ busCode: "AB-2222-GN" }));
  assert.equal(busA.data.numeroTicket, "AB-1111-GN-D1-20261130-0001");
  assert.equal(busB.data.numeroTicket, "AB-2222-GN-D1-20261130-0001");
});

// Reproduit la collision visée par l'audit : deux appareils (donc deux stockages locaux distincts,
// chacun son propre MemoryReceiverStore) utilisés pour le même bus le même jour auraient, sans
// préfixe, exactement le même compteur local (chacun reparti de zéro).
test("deux appareils distincts sur le même bus le même jour ne produisent jamais le même numéro de ticket", async () => {
  const appareilA = new MemoryReceiverStore();
  const appareilB = new MemoryReceiverStore();
  const venteA = await appareilA.createSale(venteDeBase({ appareilId: "appareil-A", prefixeAppareil: "D1" }));
  const venteB = await appareilB.createSale(venteDeBase({ appareilId: "appareil-B", prefixeAppareil: "D2" }));
  assert.equal(venteA.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(venteB.data.numeroTicket, "AB-1234-GN-D2-20261130-0001");
  assert.notEqual(venteA.data.numeroTicket, venteB.data.numeroTicket);
});

test("un double appui (même clientVenteId) ne crée jamais une seconde vente", async () => {
  const store = new MemoryReceiverStore();
  const vente = venteDeBase();
  const premiere = await store.createSale(vente);
  await assert.rejects(() => store.createSale(vente), /déjà utilisé/);
  // Le compteur n'a pas non plus avancé une seconde fois : un ticket suivant reprend bien à 0002.
  const suivante = await store.createSale(venteDeBase());
  assert.equal(premiere.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(suivante.data.numeroTicket, "AB-1234-GN-D1-20261130-0002");
  assert.equal((await store.getSales()).length, 2);
});

test("tout fonctionne hors ligne : aucune de ces opérations ne dépend du réseau", async () => {
  const store = new MemoryReceiverStore();
  const vente = await store.createSale(venteDeBase());
  assert.equal(vente.status, "PENDING");
  assert.equal((await store.getPendingSales()).length, 1);
  assert.equal(await store.countUnsyncedSales(vente.data.serviceId), 1);
  await store.markSaleSynced(vente.data.clientVenteId, { venteId: "serveur-1" });
  assert.equal(await store.countUnsyncedSales(vente.data.serviceId), 0);
});

test("retrySale ne remet en attente qu'une vente REJECTED", async () => {
  const store = new MemoryReceiverStore();
  const vente = await store.createSale(venteDeBase());
  await store.retrySale(vente.data.clientVenteId); // encore PENDING : ne doit rien changer.
  assert.equal((await store.getSales())[0].status, "PENDING");
  await store.markSaleRejected(vente.data.clientVenteId, "Tarif incohérent");
  await store.retrySale(vente.data.clientVenteId);
  assert.equal((await store.getSales())[0].status, "PENDING");
});

test("recordDuplicatePrint ne crée pas de nouvelle vente et incrémente un compteur de réimpressions", async () => {
  const store = new MemoryReceiverStore();
  const vente = await store.createSale(venteDeBase());
  const premiereReimpression = await store.recordDuplicatePrint(vente.data.clientVenteId);
  const secondeReimpression = await store.recordDuplicatePrint(vente.data.clientVenteId);
  assert.equal(premiereReimpression, 1);
  assert.equal(secondeReimpression, 2);
  assert.equal((await store.getSales()).length, 1);
});

test("recordDuplicatePrint repasse une vente déjà SYNCED en PENDING pour reporter le nouveau compteur", async () => {
  const store = new MemoryReceiverStore();
  const vente = await store.createSale(venteDeBase());
  await store.markSaleSynced(vente.data.clientVenteId, { venteId: "serveur-1" });
  await store.recordDuplicatePrint(vente.data.clientVenteId);
  assert.equal((await store.getSales())[0].status, "PENDING");
});
