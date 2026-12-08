import { jourConakry } from "./ticket/jour-conakry.js";

export class MemoryReceiverStore {
  configurations = new Map();
  sales = new Map();
  counters = new Map(); // clé : `${busCode}|${jour}`
  duplicatePrints = new Map();
  rapportsJournaliers = new Map();

  async saveConfiguration(configuration) {
    this.configurations.set(configuration.service.id, structuredClone(configuration));
  }

  async getConfiguration(serviceId) {
    const configuration = this.configurations.get(serviceId);
    return configuration ? structuredClone(configuration) : null;
  }

  async listConfigurations() {
    return [...this.configurations.values()].map((configuration) => structuredClone(configuration));
  }

  peekNextTicketNumber(busCode, prefixeAppareil, vendueAtClient) {
    const jour = jourConakry(vendueAtClient);
    const counter = (this.counters.get(`${busCode}|${jour}`) ?? 0) + 1;
    const compteur = String(counter).padStart(4, "0");
    return { jour, compteur, numeroTicket: `${busCode}-${prefixeAppareil}-${jour}-${compteur}` };
  }

  async createSale(input) {
    if (this.sales.has(input.clientVenteId)) {
      throw new Error(`Identifiant de vente déjà utilisé : ${input.clientVenteId}`);
    }
    const jour = jourConakry(input.vendueAtClient);
    const cle = `${input.busCode}|${jour}`;
    const counter = (this.counters.get(cle) ?? 0) + 1;
    this.counters.set(cle, counter);
    const { prefixeAppareil, ...donneesVente } = input;
    const sale = {
      data: {
        ...donneesVente,
        numeroTicket: `${input.busCode}-${prefixeAppareil}-${jour}-${String(counter).padStart(4, "0")}`,
        duplicataCount: 0,
      },
      status: "PENDING",
      message: null,
      duplicateCount: 0,
    };
    this.sales.set(input.clientVenteId, sale);
    return structuredClone(sale);
  }

  async getSales(serviceId) {
    return [...this.sales.values()]
      .filter(({ data }) => !serviceId || data.serviceId === serviceId)
      .sort((left, right) => right.data.vendueAtClient.localeCompare(left.data.vendueAtClient))
      .map((sale) => ({
        ...structuredClone(sale),
        duplicateCount: this.duplicatePrints.get(sale.data.clientVenteId) ?? 0,
      }));
  }

  async getPendingSales() {
    return [...this.sales.values()]
      .filter((sale) => sale.status === "PENDING")
      .map((sale) => structuredClone(sale));
  }

  async countUnsyncedSales(serviceId) {
    return [...this.sales.values()].filter(
      (sale) => sale.data.serviceId === serviceId && sale.status !== "SYNCED",
    ).length;
  }

  async markSaleSynced(clientVenteId, result) {
    const sale = this.sales.get(clientVenteId);
    if (!sale) throw new Error(`Vente locale introuvable : ${clientVenteId}`);
    this.sales.set(clientVenteId, { ...sale, status: "SYNCED", serverResult: result, message: null });
  }

  async markSaleRejected(clientVenteId, message) {
    const sale = this.sales.get(clientVenteId);
    if (!sale) throw new Error(`Vente locale introuvable : ${clientVenteId}`);
    this.sales.set(clientVenteId, { ...sale, status: "REJECTED", message });
  }

  async retrySale(clientVenteId) {
    const sale = this.sales.get(clientVenteId);
    if (!sale || sale.status !== "REJECTED") return;
    this.sales.set(clientVenteId, { ...sale, status: "PENDING", message: null });
  }

  async recordDuplicatePrint(clientVenteId) {
    const sale = this.sales.get(clientVenteId);
    if (!sale) throw new Error(`Vente locale introuvable : ${clientVenteId}`);
    const count = (this.duplicatePrints.get(clientVenteId) ?? 0) + 1;
    this.duplicatePrints.set(clientVenteId, count);
    // Si la vente était déjà synchronisée, on la repasse en attente pour reporter ce nouveau
    // compteur au serveur (voir sqlite-receiver-store.js pour la même règle côté stockage natif).
    this.sales.set(clientVenteId, {
      ...sale,
      data: { ...sale.data, duplicataCount: count },
      status: sale.status === "SYNCED" ? "PENDING" : sale.status,
    });
    return count;
  }

  // Même rôle que SqliteReceiverStore.saveRapportJournalier/getLatestRapportJournalier : un simple
  // cache pour la consultation hors ligne du dernier rapport journalier figé.
  async saveRapportJournalier(rapport) {
    this.rapportsJournaliers.set(rapport.id, structuredClone(rapport));
  }

  async getLatestRapportJournalier() {
    const rapports = [...this.rapportsJournaliers.values()].sort((left, right) => right.dateJour.localeCompare(left.dateJour));
    return rapports[0] ? structuredClone(rapports[0]) : null;
  }
}
