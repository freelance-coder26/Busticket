// Teste SqliteReceiverStore — le store RÉELLEMENT utilisé en production sur l'APK Android (voir
// getReceiverStore() : SqliteReceiverStore si Capacitor.isNativePlatform(), MemoryReceiverStore sinon).
// Jusqu'ici seul MemoryReceiverStore (le repli dev) était testé ; ce fichier couvre le chemin critique
// réel en remplaçant uniquement le plugin natif @capacitor-community/sqlite par un adaptateur vers
// node:sqlite (SQLite réel, embarqué dans Node 22+), pas par un mock qui réimplémente sa propre logique :
// les mêmes requêtes SQL que sqlite-receiver-store.js tourne réellement, avec de vraies contraintes
// (UNIQUE, CHECK, PRIMARY KEY) et de vraies transactions (BEGIN/COMMIT/ROLLBACK).
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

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

// Adapte l'API du plugin @capacitor-community/sqlite (query/run/execute/beginTransaction/...) vers
// node:sqlite (DatabaseSync), pour que sqlite-receiver-store.js exécute ses vraies requêtes contre un
// vrai moteur SQLite plutôt que contre une réimplémentation qui pourrait diverger silencieusement.
class FakeCapacitorDatabase {
  constructor() {
    this.db = new DatabaseSync(":memory:");
  }

  async open() {}

  async execute(sql) {
    this.db.exec(sql);
    return { changes: { changes: 0 } };
  }

  async run(sql, params = []) {
    const result = this.db.prepare(sql).run(...params);
    return { changes: { changes: result.changes, lastId: result.lastInsertRowid } };
  }

  async query(sql, params = []) {
    const values = this.db.prepare(sql).all(...params);
    return { values };
  }

  async beginTransaction() { this.db.exec("BEGIN"); }
  async commitTransaction() { this.db.exec("COMMIT"); }
  async rollbackTransaction() { this.db.exec("ROLLBACK"); }
}

class FakeSQLiteConnection {
  async isSecretStored() { return { result: true }; }
  async setEncryptionSecret() {}
  async createConnection() { return new FakeCapacitorDatabase(); }
}

// Un seul mock par processus de test (voir test/components/LoginPage.native.test.tsx) : ici la même
// valeur sert à chaque test, donc un seul fichier suffit (pas besoin de l'isoler par test).
async function nouveauStore(t) {
  t.mock.module("@capacitor-community/sqlite", {
    namedExports: { CapacitorSQLite: {}, SQLiteConnection: FakeSQLiteConnection },
  });
  t.mock.module("@capacitor/core", {
    namedExports: { Capacitor: { isNativePlatform: () => true } },
  });
  const { SqliteReceiverStore } = await import("./sqlite-receiver-store.js");
  return SqliteReceiverStore.open();
}

test("peekNextTicketNumber est un aperçu rejouable : il ne consomme jamais le compteur", async (t) => {
  const store = await nouveauStore(t);
  const premierApercu = await store.peekNextTicketNumber("AB-1234-GN", "D1", JOUR_1);
  const secondApercu = await store.peekNextTicketNumber("AB-1234-GN", "D1", JOUR_1);
  assert.equal(premierApercu.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.deepEqual(premierApercu, secondApercu);
});

test("createSale incrémente le compteur de façon unique, par bus et par jour", async (t) => {
  const store = await nouveauStore(t);
  const premiere = await store.createSale(venteDeBase());
  const deuxieme = await store.createSale(venteDeBase());
  const troisieme = await store.createSale(venteDeBase());
  assert.equal(premiere.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(deuxieme.data.numeroTicket, "AB-1234-GN-D1-20261130-0002");
  assert.equal(troisieme.data.numeroTicket, "AB-1234-GN-D1-20261130-0003");
});

test("le compteur repart à 0001 pour un nouveau jour, même bus", async (t) => {
  const store = await nouveauStore(t);
  const veille = await store.createSale(venteDeBase({ vendueAtClient: JOUR_1 }));
  const lendemain = await store.createSale(venteDeBase({ vendueAtClient: JOUR_2 }));
  assert.equal(veille.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(lendemain.data.numeroTicket, "AB-1234-GN-D1-20261201-0001");
});

test("deux bus distincts ont des compteurs indépendants le même jour", async (t) => {
  const store = await nouveauStore(t);
  const busA = await store.createSale(venteDeBase({ busCode: "AB-1111-GN" }));
  const busB = await store.createSale(venteDeBase({ busCode: "AB-2222-GN" }));
  assert.equal(busA.data.numeroTicket, "AB-1111-GN-D1-20261130-0001");
  assert.equal(busB.data.numeroTicket, "AB-2222-GN-D1-20261130-0001");
});

// Reproduit la collision visée par l'audit : deux appareils (donc deux bases locales distinctes)
// utilisés pour le même bus le même jour auraient, sans préfixe, exactement le même compteur local.
test("deux appareils distincts sur le même bus le même jour ne produisent jamais le même numéro de ticket", async (t) => {
  const appareilA = await nouveauStore(t);
  // t.mock.module ne peut être appelé qu'une fois par module mocké dans un même test : le second
  // appareil réutilise le mock déjà enregistré par nouveauStore ci-dessus pour ouvrir sa propre base
  // en mémoire, indépendante de celle du premier (comme deux téléphones distincts le seraient).
  const { SqliteReceiverStore } = await import("./sqlite-receiver-store.js");
  const appareilB = await SqliteReceiverStore.open();
  const venteA = await appareilA.createSale(venteDeBase({ prefixeAppareil: "D1" }));
  const venteB = await appareilB.createSale(venteDeBase({ prefixeAppareil: "D2" }));
  assert.equal(venteA.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(venteB.data.numeroTicket, "AB-1234-GN-D2-20261130-0001");
  assert.notEqual(venteA.data.numeroTicket, venteB.data.numeroTicket);
});

// Contrairement à MemoryReceiverStore (qui vérifie explicitement Map.has avant d'écrire), ici c'est la
// contrainte PRIMARY KEY réelle sur receiver_sales.client_id qui empêche le doublon : ce test vérifie
// que la transaction entière (y compris la mise à jour du compteur, faite AVANT l'écrasement du
// doublon) est bien annulée par rollbackTransaction, pas seulement l'insertion qui échoue.
test("un double appui (même clientVenteId) ne crée jamais une seconde vente, et n'avance pas le compteur", async (t) => {
  const store = await nouveauStore(t);
  const vente = venteDeBase();
  const premiere = await store.createSale(vente);
  await assert.rejects(() => store.createSale(vente));
  // Le compteur n'a pas avancé une seconde fois grâce au rollback : un ticket suivant reprend à 0002.
  const suivante = await store.createSale(venteDeBase());
  assert.equal(premiere.data.numeroTicket, "AB-1234-GN-D1-20261130-0001");
  assert.equal(suivante.data.numeroTicket, "AB-1234-GN-D1-20261130-0002");
  assert.equal((await store.getSales()).length, 2);
});

test("tout fonctionne hors ligne : aucune de ces opérations ne dépend du réseau", async (t) => {
  const store = await nouveauStore(t);
  const vente = await store.createSale(venteDeBase());
  assert.equal(vente.status, "PENDING");
  assert.equal((await store.getPendingSales()).length, 1);
  assert.equal(await store.countUnsyncedSales(vente.data.serviceId), 1);
  await store.markSaleSynced(vente.data.clientVenteId, { venteId: "serveur-1" });
  assert.equal(await store.countUnsyncedSales(vente.data.serviceId), 0);
});

test("retrySale ne remet en attente qu'une vente REJECTED", async (t) => {
  const store = await nouveauStore(t);
  const vente = await store.createSale(venteDeBase());
  await store.retrySale(vente.data.clientVenteId); // encore PENDING : ne doit rien changer.
  assert.equal((await store.getSales())[0].status, "PENDING");
  await store.markSaleRejected(vente.data.clientVenteId, "Tarif incohérent");
  await store.retrySale(vente.data.clientVenteId);
  assert.equal((await store.getSales())[0].status, "PENDING");
});

test("markSaleSynced/markSaleRejected sur une vente inconnue lève une erreur explicite", async (t) => {
  const store = await nouveauStore(t);
  await assert.rejects(() => store.markSaleSynced("inconnu", {}), /introuvable/);
  await assert.rejects(() => store.markSaleRejected("inconnu", "motif"), /introuvable/);
});

test("recordDuplicatePrint ne crée pas de nouvelle vente et incrémente un compteur de réimpressions", async (t) => {
  const store = await nouveauStore(t);
  const vente = await store.createSale(venteDeBase());
  const premiereReimpression = await store.recordDuplicatePrint(vente.data.clientVenteId);
  const secondeReimpression = await store.recordDuplicatePrint(vente.data.clientVenteId);
  assert.equal(premiereReimpression, 1);
  assert.equal(secondeReimpression, 2);
  const [sale] = await store.getSales();
  assert.equal(sale.duplicateCount, 2);
  assert.equal(JSON.parse(JSON.stringify(sale.data)).duplicataCount, 2);
});

test("recordDuplicatePrint repasse une vente déjà SYNCED en PENDING pour reporter le nouveau compteur", async (t) => {
  const store = await nouveauStore(t);
  const vente = await store.createSale(venteDeBase());
  await store.markSaleSynced(vente.data.clientVenteId, { venteId: "serveur-1" });
  await store.recordDuplicatePrint(vente.data.clientVenteId);
  assert.equal((await store.getSales())[0].status, "PENDING");
});

test("recordDuplicatePrint sur une vente inconnue lève une erreur explicite", async (t) => {
  const store = await nouveauStore(t);
  await assert.rejects(() => store.recordDuplicatePrint("inconnu"), /introuvable/);
});

test("getSales filtre par service et conserve l'ordre d'insertion (plus récent en premier)", async (t) => {
  const store = await nouveauStore(t);
  await store.createSale(venteDeBase({ serviceId: "service-1" }));
  await store.createSale(venteDeBase({ serviceId: "service-2" }));
  const troisieme = await store.createSale(venteDeBase({ serviceId: "service-1" }));
  const service1 = await store.getSales("service-1");
  assert.equal(service1.length, 2);
  assert.equal(service1[0].data.clientVenteId, troisieme.data.clientVenteId);
  assert.equal((await store.getSales()).length, 3);
});

test("saveConfiguration/getConfiguration/listConfigurations persistent et relisent une configuration", async (t) => {
  const store = await nouveauStore(t);
  const configuration = { service: { id: "service-1", statut: "OUVERT" }, tarif: { montantGnf: 2000 }, maxTroncons: 4 };
  assert.equal(await store.getConfiguration("service-1"), null);
  await store.saveConfiguration(configuration);
  assert.deepEqual(await store.getConfiguration("service-1"), configuration);
  // Écraser la même clé (service_id) ne doit pas créer de doublon (ON CONFLICT DO UPDATE).
  const misAJour = { ...configuration, tarif: { montantGnf: 2500 } };
  await store.saveConfiguration(misAJour);
  assert.equal((await store.listConfigurations()).length, 1);
  assert.deepEqual(await store.getConfiguration("service-1"), misAJour);
});

test("saveRapportJournalier/getLatestRapportJournalier conservent le rapport le plus récent par date", async (t) => {
  const store = await nouveauStore(t);
  assert.equal(await store.getLatestRapportJournalier(), null);
  await store.saveRapportJournalier({ id: "r1", dateJour: "2026-11-30", totalTickets: 5 });
  await store.saveRapportJournalier({ id: "r2", dateJour: "2026-12-01", totalTickets: 7 });
  const dernier = await store.getLatestRapportJournalier();
  assert.equal(dernier.id, "r2");
  assert.equal(dernier.totalTickets, 7);
});
