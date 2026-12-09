import { apiDownload, apiRequest } from "../../services/api.js";
import type {
  Account,
  AuditEvent,
  Bus,
  Carrier,
  Data,
  Device,
  Line,
  PlatformStats,
  RapportJournalierDetail,
  RapportJournalierResume,
  Report,
  Sale,
  SaleDetail,
  Service,
  SessionActive,
} from "./types";

type RequestMethod = "POST" | "PATCH" | "DELETE";

// La connexion se fait désormais sur des pages dédiées (app/page.tsx, app/plateforme/page.tsx)
// qui appellent directement apiRequest("/auth/login", ...).

export function logout(): Promise<unknown> {
  return apiRequest("/auth/logout", { method: "POST" });
}

export async function listSessions(): Promise<SessionActive[]> {
  const result = await apiRequest<{ sessions: SessionActive[] }>("/auth/sessions");
  return result.sessions;
}

export function revokeSession(id: string): Promise<unknown> {
  return apiRequest(`/auth/sessions/${id}`, { method: "DELETE" });
}

export function runAdminAction(path: string, method: RequestMethod, body?: unknown): Promise<unknown> {
  return apiRequest(path, { method, body });
}

export async function downloadSalesExport(from: string, to: string, format: "csv" | "excel"): Promise<void> {
  const query = new URLSearchParams({ du: from, au: to, format });
  const blob = await apiDownload(`/ventes/export?${query.toString()}`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ventes-${from}-${to}.${format === "excel" ? "xls" : "csv"}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadAuditExport(
  from: string,
  to: string,
  action: string,
  entite: string,
  format: "csv" | "excel",
): Promise<void> {
  const query = new URLSearchParams({ du: from, au: to, format });
  if (action) query.set("action", action);
  if (entite) query.set("entite", entite);
  const blob = await apiDownload(`/journal-audit/export?${query.toString()}`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `journal-audit-${from}-${to}.${format === "excel" ? "xls" : "csv"}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function getSaleDetail(id: string): Promise<SaleDetail> {
  const result = await apiRequest<{ vente: SaleDetail }>(`/ventes/${id}`);
  return result.vente;
}

export async function getRapportDetail(id: string): Promise<RapportJournalierDetail> {
  const result = await apiRequest<{ rapport: RapportJournalierDetail }>(`/journees/${id}`);
  return result.rapport;
}

type LoadAdminPageOptions = {
  page: string;
  from: string;
  to: string;
  pageNumber: number;
  busId: string;
  lineId: string;
  receiverId: string;
  status: string;
  action: string;
  entite: string;
  role?: string;
};

export async function loadAdminPage({
  page,
  from,
  to,
  pageNumber,
  busId,
  lineId,
  receiverId,
  status,
  action,
  entite,
  role,
}: LoadAdminPageOptions): Promise<Data> {
  // Le nouvel aperçu du jour (section 5) se recharge lui-même sur GET /dashboard : rien à préparer ici.
  // "equipe" fait de même pour chauffeurs/receveurs/gestionnaires/contrôleurs (voir EquipeEcran.tsx).
  if (page === "dashboard" || page === "equipe") return {};

  // Ancien tableau de bord détaillé par période (écarts par bus, services silencieux, export) :
  // conservé à l'identique sous un autre id de page, voir shared/admin-utils.js.
  if (page === "analyse") {
    const report = await apiRequest<Report>(`/rapports?du=${from}&au=${to}`);
    if (role === "TRANSPORTEUR") {
      const [buses, services] = await Promise.all([
        apiRequest<{ bus: Bus[] }>("/bus"),
        apiRequest<{ services: Service[] }>("/services"),
      ]);
      return { analyse: report, buses: buses.bus, services: services.services };
    }
    return { analyse: report };
  }

  if (page === "ventes") {
    const query = new URLSearchParams({ page: String(pageNumber), limit: "50", du: from, au: to });
    if (busId) query.set("busId", busId);
    if (lineId) query.set("ligneId", lineId);
    if (receiverId) query.set("receveurId", receiverId);
    if (status) query.set("annulee", status);

    const payload = await apiRequest<{ ventes: Sale[]; page: number; limite: number; total: number }>(`/ventes?${query.toString()}`);
    if (role === "TRANSPORTEUR" || role === "GESTIONNAIRE") {
      const [busResult, lineResult, userResult] = await Promise.all([
        apiRequest<{ bus: Bus[] }>("/bus"),
        apiRequest<{ lignes: Line[] }>("/lignes"),
        apiRequest<{ utilisateurs: Account[] }>("/utilisateurs"),
      ]);
      return {
        ...payload,
        availableBuses: busResult.bus,
        availableLines: lineResult.lignes,
        availableUsers: userResult.utilisateurs,
      };
    }
    return payload;
  }

  if (page === "journees") {
    // page/limit étaient absents jusqu'ici : la route backend retombait toujours sur sa page 1 par
    // défaut (31 résultats), sans aucun moyen de voir les journées plus anciennes au-delà.
    const query = new URLSearchParams({ page: String(pageNumber), limit: "50" });
    if (busId) query.set("busId", busId);
    if (receiverId) query.set("receveurId", receiverId);
    const payload = await apiRequest<{ rapports: RapportJournalierResume[]; page: number; limite: number; total: number }>(`/journees?${query.toString()}`);
    if (role === "TRANSPORTEUR" || role === "GESTIONNAIRE") {
      const [busResult, userResult] = await Promise.all([
        apiRequest<{ bus: Bus[] }>("/bus"),
        apiRequest<{ utilisateurs: Account[] }>("/utilisateurs"),
      ]);
      return { ...payload, availableBuses: busResult.bus, availableUsers: userResult.utilisateurs };
    }
    return payload;
  }

  if (page === "audit") {
    const query = new URLSearchParams({ page: String(pageNumber), limit: "50", du: from, au: to });
    if (action) query.set("action", action);
    if (entite) query.set("entite", entite);
    return apiRequest<{ evenements: AuditEvent[]; page: number; limite: number; total: number }>(`/journal-audit?${query.toString()}`);
  }

  // "plateforme" (Vue d'ensemble, avec les indicateurs par période) et "transporteurs" (gestion pure :
  // création, modification, activation) sont deux pages distinctes de la sidebar, voir shared/admin-utils.js.
  if (page === "plateforme") {
    const query = new URLSearchParams({ du: from, au: to });
    // Vue d'ensemble, pas une liste paginée : la limite serveur par défaut (100, le plafond autorisé
    // par parsePagination) suffit largement au nombre d'organisations sur la plateforme à cette échelle.
    const [carriersResult, stats] = await Promise.all([
      apiRequest<{ transporteurs: Carrier[] }>("/transporteurs"),
      apiRequest<PlatformStats>(`/transporteurs/stats?${query.toString()}`),
    ]);
    return { ...carriersResult, stats };
  }

  const route = page === "lignes" ? "lignes" : page;
  const key = page === "bus" ? "bus"
    : page === "lignes" ? "lignes"
      : page === "appareils" ? "appareils"
        : page === "tarifs" ? "tarifs"
          : page === "transporteurs" ? "transporteurs"
            : "services";
  // Ces listes principales sont paginées côté serveur (voir backend/src/routes/*.js) : les appels
  // « dropdown » plus bas (availableBuses, availableLines...) restent volontairement non paginés, la
  // limite par défaut de 100 leur suffit tant que le parc reste à cette échelle.
  const paginatedListPages = new Set(["bus", "lignes", "appareils", "services", "tarifs", "transporteurs"]);
  const query = paginatedListPages.has(page)
    ? `?${new URLSearchParams({ page: String(pageNumber), limit: "100" }).toString()}`
    : "";
  const result = await apiRequest<Record<string, unknown>>(`/${route}${query}`);
  const payload: Data = { [key]: result[key] };
  if (paginatedListPages.has(page)) payload.total = result.total;

  if (page === "services") {
    const [busResult, lineResult, userResult] = await Promise.all([
      apiRequest<{ bus: Bus[] }>("/bus"),
      apiRequest<{ lignes: Line[] }>("/lignes"),
      apiRequest<{ utilisateurs: Account[] }>("/utilisateurs"),
    ]);
    const deviceResult = role === "TRANSPORTEUR"
      ? await apiRequest<{ appareils: Device[] }>("/appareils")
      : null;
    Object.assign(payload, {
      availableBuses: busResult.bus,
      availableLines: lineResult.lignes,
      availableUsers: userResult.utilisateurs,
      availableDevices: deviceResult?.appareils ?? [],
    });
  }

  if (page === "appareils") {
    const accounts = await apiRequest<{ utilisateurs: Account[] }>("/utilisateurs");
    payload.receivers = accounts.utilisateurs.filter((account) => account.role === "RECEVEUR");
  }

  return payload;
}
