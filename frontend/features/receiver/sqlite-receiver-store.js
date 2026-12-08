import { Capacitor } from "@capacitor/core";
import { CapacitorSQLite, SQLiteConnection } from "@capacitor-community/sqlite";
import { MemoryReceiverStore } from "./memory-receiver-store.js";
import { jourConakry } from "./ticket/jour-conakry.js";

const DATABASE_NAME = "gorohitech_receiver";
let storePromise;

// La base locale (ventes, montants, numéros de ticket) est chiffrée avec SQLCipher, déjà embarqué
// par le plugin, plutôt que stockée en clair : un téléphone perdu ou sauvegardé n'expose plus le
// détail des ventes. La passphrase est générée une seule fois par installation, puis conservée par
// le plugin dans son propre stockage sécurisé natif (Android Keystore) — jamais par nous, jamais en
// JS : isSecretStored() dit si cette étape a déjà eu lieu, pour ne jamais la refaire.
function genererPassphraseChiffrement() {
  return Array.from(
    globalThis.crypto.getRandomValues(new Uint8Array(32)),
    (octet) => octet.toString(16).padStart(2, "0"),
  ).join("");
}

async function assurerPassphraseChiffrement(connection) {
  const { result: dejaStockee } = await connection.isSecretStored();
  if (!dejaStockee) await connection.setEncryptionSecret(genererPassphraseChiffrement());
}

export class SqliteReceiverStore {
  constructor(database) {
    this.database = database;
  }

  static async open() {
    const connection = new SQLiteConnection(CapacitorSQLite);
    await assurerPassphraseChiffrement(connection);
    // mode "secret" : crée (1er lancement) ou rouvre (lancements suivants) la base avec la passphrase
    // déjà provisionnée ci-dessus — jamais "no-encryption". Une base déjà créée en clair par une
    // version antérieure de l'app devrait être purgée (désinstallation) avant cette mise à jour,
    // SQLCipher ne pouvant pas rouvrir un fichier non chiffré avec une clé.
    const database = await connection.createConnection(DATABASE_NAME, true, "secret", 1, false);
    await database.open();
    await database.execute(`
      CREATE TABLE IF NOT EXISTS service_configs (
        service_id TEXT PRIMARY KEY NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS receiver_sales (
        client_id TEXT PRIMARY KEY NOT NULL,
        ticket_number TEXT UNIQUE NOT NULL,
        service_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('PENDING', 'SYNCED', 'REJECTED')),
        message TEXT,
        server_result_json TEXT
      );
      CREATE INDEX IF NOT EXISTS receiver_sales_service_idx
        ON receiver_sales(service_id, ticket_number);
      CREATE TABLE IF NOT EXISTS ticket_reprints (
        client_id TEXT PRIMARY KEY NOT NULL,
        duplicate_count INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0)
      );
      CREATE TABLE IF NOT EXISTS ticket_counters_bus_jour (
        bus_code TEXT NOT NULL,
        jour TEXT NOT NULL,
        current_value INTEGER NOT NULL,
        PRIMARY KEY (bus_code, jour)
      );
      CREATE TABLE IF NOT EXISTS rapports_journaliers (
        id TEXT PRIMARY KEY NOT NULL,
        date_jour TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
    `);
    return new SqliteReceiverStore(database);
  }

  async saveConfiguration(configuration) {
    await this.database.run(
      `INSERT INTO service_configs(service_id, payload_json) VALUES(?, ?)
       ON CONFLICT(service_id) DO UPDATE SET payload_json = excluded.payload_json`,
      [configuration.service.id, JSON.stringify(configuration)],
    );
  }

  async getConfiguration(serviceId) {
    const result = await this.database.query(
      "SELECT payload_json FROM service_configs WHERE service_id = ?",
      [serviceId],
    );
    return result.values?.[0] ? JSON.parse(result.values[0].payload_json) : null;
  }

  async listConfigurations() {
    const result = await this.database.query("SELECT payload_json FROM service_configs");
    return (result.values ?? []).map(({ payload_json }) => JSON.parse(payload_json));
  }

  // Compteur par bus et par jour (Africa/Conakry) : un même bus repart à 0001 chaque jour, quel que
  // soit l'appareil utilisé. Ce compteur local reste la source de vérité hors ligne, mais n'est pas
  // partagé entre appareils : le préfixe propre à chaque appareil (prefixeAppareil, voir
  // Appareil.prefixeTicket côté serveur) est ce qui garantit l'unicité du numéro final si deux
  // appareils vendent pour le même bus le même jour (remplacement en cours de trajet, trajets
  // successifs confiés à des appareils différents), même si leurs compteurs locaux coïncident.
  async peekNextTicketNumber(busCode, prefixeAppareil, vendueAtClient) {
    const jour = jourConakry(vendueAtClient);
    const result = await this.database.query(
      "SELECT current_value FROM ticket_counters_bus_jour WHERE bus_code = ? AND jour = ?",
      [busCode, jour],
    );
    const compteur = String((result.values?.[0]?.current_value ?? 0) + 1).padStart(4, "0");
    return { jour, compteur, numeroTicket: `${busCode}-${prefixeAppareil}-${jour}-${compteur}` };
  }

  async createSale(input) {
    await this.database.beginTransaction();
    try {
      const jour = jourConakry(input.vendueAtClient);
      const result = await this.database.query(
        "SELECT current_value FROM ticket_counters_bus_jour WHERE bus_code = ? AND jour = ?",
        [input.busCode, jour],
      );
      const counter = (result.values?.[0]?.current_value ?? 0) + 1;
      const compteur = String(counter).padStart(4, "0");
      const ticket = {
        clientVenteId: input.clientVenteId,
        numeroTicket: `${input.busCode}-${input.prefixeAppareil}-${jour}-${compteur}`,
        serviceId: input.serviceId,
        appareilId: input.appareilId,
        busCode: input.busCode,
        troncons: input.troncons,
        prixUnitaireGnf: input.prixUnitaireGnf,
        montantGnf: input.montantGnf,
        vendueAtClient: input.vendueAtClient,
        duplicataCount: 0,
      };
      await this.database.run(
        `INSERT INTO ticket_counters_bus_jour(bus_code, jour, current_value) VALUES(?, ?, ?)
         ON CONFLICT(bus_code, jour) DO UPDATE SET current_value = excluded.current_value`,
        [input.busCode, jour, counter],
      );
      await this.database.run(
        `INSERT INTO receiver_sales
          (client_id, ticket_number, service_id, device_id, payload_json, status)
         VALUES(?, ?, ?, ?, ?, 'PENDING')`,
        [input.clientVenteId, ticket.numeroTicket, input.serviceId, input.appareilId, JSON.stringify(ticket)],
      );
      await this.database.commitTransaction();
      return { data: ticket, status: "PENDING", message: null };
    } catch (error) {
      await this.database.rollbackTransaction();
      throw error;
    }
  }

  async getSales(serviceId) {
    const result = serviceId
      ? await this.database.query(
        `SELECT sales.*, COALESCE(reprints.duplicate_count, 0) AS duplicate_count
         FROM receiver_sales AS sales
         LEFT JOIN ticket_reprints AS reprints ON reprints.client_id = sales.client_id
         WHERE sales.service_id = ? ORDER BY sales.rowid DESC`,
        [serviceId],
      )
      : await this.database.query(
        `SELECT sales.*, COALESCE(reprints.duplicate_count, 0) AS duplicate_count
         FROM receiver_sales AS sales
         LEFT JOIN ticket_reprints AS reprints ON reprints.client_id = sales.client_id
         ORDER BY sales.rowid DESC`,
      );
    return (result.values ?? []).map((row) => ({
      data: JSON.parse(row.payload_json),
      status: row.status,
      message: row.message,
      serverResult: row.server_result_json ? JSON.parse(row.server_result_json) : null,
      duplicateCount: row.duplicate_count,
    }));
  }

  async getPendingSales() {
    const result = await this.database.query(
      "SELECT payload_json FROM receiver_sales WHERE status = 'PENDING' ORDER BY rowid",
    );
    return (result.values ?? []).map((row) => ({ data: JSON.parse(row.payload_json), status: "PENDING" }));
  }

  async countUnsyncedSales(serviceId) {
    const result = await this.database.query(
      "SELECT COUNT(*) AS count FROM receiver_sales WHERE service_id = ? AND status != 'SYNCED'",
      [serviceId],
    );
    return result.values?.[0]?.count ?? 0;
  }

  async markSaleSynced(clientVenteId, result) {
    const update = await this.database.run(
      `UPDATE receiver_sales SET status = 'SYNCED', message = NULL, server_result_json = ?
       WHERE client_id = ?`,
      [JSON.stringify(result), clientVenteId],
    );
    if (!update.changes?.changes) throw new Error(`Vente locale introuvable : ${clientVenteId}`);
  }

  async markSaleRejected(clientVenteId, message) {
    const update = await this.database.run(
      "UPDATE receiver_sales SET status = 'REJECTED', message = ? WHERE client_id = ?",
      [message, clientVenteId],
    );
    if (!update.changes?.changes) throw new Error(`Vente locale introuvable : ${clientVenteId}`);
  }

  async retrySale(clientVenteId) {
    await this.database.run(
      "UPDATE receiver_sales SET status = 'PENDING', message = NULL WHERE client_id = ? AND status = 'REJECTED'",
      [clientVenteId],
    );
  }

  // Une réimpression ne crée jamais de nouvelle vente ; elle met seulement à jour le compteur de
  // réimpressions, imprimé en DUPLICATA. Si la vente d'origine était déjà synchronisée, on la
  // repasse en attente pour que ce nouveau compteur soit aussi reporté au serveur (voir
  // services/sales.js côté backend, qui l'accepte sans dupliquer la vente grâce au clientVenteId).
  async recordDuplicatePrint(clientVenteId) {
    const result = await this.database.run(
      `INSERT INTO ticket_reprints(client_id, duplicate_count)
       SELECT client_id, 1 FROM receiver_sales WHERE client_id = ?
       ON CONFLICT(client_id) DO UPDATE SET duplicate_count = duplicate_count + 1`,
      [clientVenteId],
    );
    if (!result.changes?.changes) throw new Error(`Vente locale introuvable : ${clientVenteId}`);
    const count = await this.database.query(
      "SELECT duplicate_count FROM ticket_reprints WHERE client_id = ?",
      [clientVenteId],
    );
    const duplicateCount = count.values?.[0]?.duplicate_count;

    const sale = await this.database.query(
      "SELECT payload_json, status FROM receiver_sales WHERE client_id = ?",
      [clientVenteId],
    );
    const row = sale.values?.[0];
    if (row) {
      const payload = { ...JSON.parse(row.payload_json), duplicataCount: duplicateCount };
      const nextStatus = row.status === "SYNCED" ? "PENDING" : row.status;
      await this.database.run(
        "UPDATE receiver_sales SET payload_json = ?, status = ? WHERE client_id = ?",
        [JSON.stringify(payload), nextStatus, clientVenteId],
      );
    }
    return duplicateCount;
  }

  // Rapport journalier figé : mis en cache localement pour qu'il reste consultable hors ligne après
  // sa clôture (la clôture elle-même exige le serveur, voir services/journees.js côté backend).
  async saveRapportJournalier(rapport) {
    await this.database.run(
      `INSERT INTO rapports_journaliers(id, date_jour, payload_json) VALUES(?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json`,
      [rapport.id, rapport.dateJour, JSON.stringify(rapport)],
    );
  }

  async getLatestRapportJournalier() {
    const result = await this.database.query(
      "SELECT payload_json FROM rapports_journaliers ORDER BY date_jour DESC LIMIT 1",
    );
    return result.values?.[0] ? JSON.parse(result.values[0].payload_json) : null;
  }
}

export function getReceiverStore() {
  if (!storePromise) {
    storePromise = Capacitor.isNativePlatform()
      ? SqliteReceiverStore.open()
      : Promise.resolve(new MemoryReceiverStore());
  }
  return storePromise;
}
