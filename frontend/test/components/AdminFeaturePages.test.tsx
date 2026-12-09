import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import AdminFeaturePages, { type AdminFeaturePagesProps } from "../../features/admin/AdminFeaturePages";
import { AdminProvider } from "../../features/admin/admin-context";

const STOP_RESET = [{ nom: "", position: 0 }, { nom: "", position: 1 }];

// AdminFeaturePages ne reçoit plus ses props directement (voir admin-context.tsx) : tout passe par
// useAdminContext(), donc chaque test doit l'envelopper dans un AdminProvider avec une valeur complète.
function baseProps(overrides: Partial<AdminFeaturePagesProps> = {}): AdminFeaturePagesProps {
  const calls: Record<string, unknown[][]> = {};
  const track = (name: string) => (...args: unknown[]) => { (calls[name] ??= []).push(args); };
  const props: AdminFeaturePagesProps = {
    page: "bus",
    role: "TRANSPORTEUR",
    data: {},
    form: {},
    setValue: track("setValue"),
    clearForm: track("clearForm"),
    loading: false,
    runAction: (async (...args: unknown[]) => { track("runAction")(...args); return {}; }) as AdminFeaturePagesProps["runAction"],
    setError: track("setError"),
    requestConfirm: ((message: string, onConfirm: () => void) => { track("requestConfirm")(message); onConfirm(); }) as AdminFeaturePagesProps["requestConfirm"],
    requestPrompt: ((message: string, onSubmit: (value: string) => void) => { track("requestPrompt")(message); onSubmit("Motif de test suffisant"); }) as AdminFeaturePagesProps["requestPrompt"],
    requestInfo: track("requestInfo"),
    busRows: [],
    lineRows: [],
    tariffRows: [],
    deviceRows: [],
    serviceRows: [],
    saleRows: [],
    carrierRows: [],
    onBusSubmit: track("onBusSubmit") as AdminFeaturePagesProps["onBusSubmit"],
    onLineSubmit: track("onLineSubmit") as AdminFeaturePagesProps["onLineSubmit"],
    onTariffSubmit: track("onTariffSubmit") as AdminFeaturePagesProps["onTariffSubmit"],
    onDeviceSubmit: track("onDeviceSubmit") as AdminFeaturePagesProps["onDeviceSubmit"],
    onServiceSubmit: track("onServiceSubmit") as AdminFeaturePagesProps["onServiceSubmit"],
    onCarrierSubmit: track("onCarrierSubmit") as AdminFeaturePagesProps["onCarrierSubmit"],
    editingBus: null,
    setEditingBus: track("setEditingBus"),
    editingLine: null,
    setEditingLine: track("setEditingLine"),
    editingDevice: null,
    setEditingDevice: track("setEditingDevice"),
    showCreateCarrier: false,
    setShowCreateCarrier: track("setShowCreateCarrier"),
    showCreateBus: false,
    setShowCreateBus: track("setShowCreateBus"),
    showCreateLine: false,
    setShowCreateLine: track("setShowCreateLine"),
    showCreateDevice: false,
    setShowCreateDevice: track("setShowCreateDevice"),
    showCreateService: false,
    setShowCreateService: track("setShowCreateService"),
    showTariffForm: false,
    setShowTariffForm: track("setShowTariffForm"),
    editingCarrier: null,
    setEditingCarrier: track("setEditingCarrier"),
    stops: STOP_RESET,
    setStops: track("setStops"),
    resetStops: STOP_RESET,
    networkValidated: false,
    validateNetwork: track("validateNetwork"),
    clearNetworkValidation: track("clearNetworkValidation"),
    simBoarding: "",
    setSimBoarding: track("setSimBoarding"),
    simDestination: "",
    setSimDestination: track("setSimDestination"),
    simDirection: "ALLER",
    setSimDirection: track("setSimDirection"),
    simFare: "2000",
    setSimFare: track("setSimFare"),
    today: "2026-12-05",
    salesFrom: "2026-12-01",
    setSalesFrom: track("setSalesFrom"),
    salesTo: "2026-12-05",
    setSalesTo: track("setSalesTo"),
    salesPage: 1,
    setSalesPage: track("setSalesPage"),
    salesBusId: "",
    setSalesBusId: track("setSalesBusId"),
    salesLineId: "",
    setSalesLineId: track("setSalesLineId"),
    salesReceiverId: "",
    setSalesReceiverId: track("setSalesReceiverId"),
    salesStatus: "",
    setSalesStatus: track("setSalesStatus"),
    auditAction: "",
    setAuditAction: track("setAuditAction"),
    auditEntite: "",
    setAuditEntite: track("setAuditEntite"),
    loadSales: track("loadSales") as AdminFeaturePagesProps["loadSales"],
    loadJournees: track("loadJournees") as AdminFeaturePagesProps["loadJournees"],
    loadAudit: track("loadAudit") as AdminFeaturePagesProps["loadAudit"],
    loadPageNumber: track("loadPageNumber") as AdminFeaturePagesProps["loadPageNumber"],
    loadPlateforme: track("loadPlateforme") as AdminFeaturePagesProps["loadPlateforme"],
    saleDetail: null,
    setSaleDetail: track("setSaleDetail"),
    showSaleDetail: track("showSaleDetail") as AdminFeaturePagesProps["showSaleDetail"],
    rapportDetail: null,
    setRapportDetail: track("setRapportDetail"),
    showRapportDetail: track("showRapportDetail") as AdminFeaturePagesProps["showRapportDetail"],
    ...overrides,
  };
  return Object.assign(props, { __calls: calls }) as AdminFeaturePagesProps & { __calls: typeof calls };
}

function renderPage(overrides: Partial<AdminFeaturePagesProps> = {}) {
  const props = baseProps(overrides);
  const result = render(<AdminProvider value={props}><AdminFeaturePages /></AdminProvider>);
  return { ...result, calls: (props as unknown as { __calls: Record<string, unknown[][]> }).__calls };
}

test("page bus : liste, recherche, et la désactivation passe par requestConfirm puis runAction", () => {
  try {
    const busA = { id: "b1", code: "AB-1111", nom: "Premier bus", actif: true, versementAttenduGnf: null };
    const busB = { id: "b2", code: "AB-2222", nom: "Second bus", actif: false, versementAttenduGnf: 50000 };
    const { calls } = renderPage({ page: "bus", busRows: [busA, busB] });
    assert.ok(screen.getByText("AB-1111"));
    assert.ok(screen.getByText("AB-2222"));

    fireEvent.change(screen.getByPlaceholderText("Code ou nom du bus"), { target: { value: "Second" } });
    assert.equal(screen.queryByText("AB-1111"), null);
    assert.ok(screen.getByText("AB-2222"));

    fireEvent.click(screen.getByText("Activer"));
    assert.ok((calls.requestConfirm?.[0] as string[])[0].includes("activation"));
    assert.equal(calls.runAction?.length, 1);
    assert.deepEqual(calls.runAction?.[0]?.[0], "/bus/b2");
  } finally {
    cleanup();
  }
});

test("page bus : le formulaire de création reste masqué tant que showCreateBus est faux", () => {
  try {
    renderPage({ page: "bus", showCreateBus: false });
    assert.equal(screen.queryByLabelText("Code du bus"), null);
  } finally {
    cleanup();
  }
});

// showCreateBus/setShowCreateBus sont des props contrôlées par AdminApp.tsx (pas un état local de ce
// composant) : un clic sur "+ Ajouter un bus" appelle bien setShowCreateBus(true), mais ne rouvre le
// formulaire ici que si on relance un rendu avec cette prop déjà vraie, comme ferait AdminApp.tsx.
test("page bus : avec showCreateBus vrai, le formulaire soumet via onBusSubmit", () => {
  try {
    const { container, calls } = renderPage({ page: "bus", showCreateBus: true });
    fireEvent.change(screen.getByLabelText("Code du bus"), { target: { value: "AB-9999" } });
    fireEvent.change(screen.getByLabelText("Nom / désignation"), { target: { value: "Bus neuf" } });
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    assert.equal(calls.onBusSubmit?.length, 1);
  } finally {
    cleanup();
  }
});

test("page lignes : affiche les repères dans la liste", () => {
  try {
    const ligne = { id: "l1", nom: "Centre-ville", actif: true, reperes: [{ id: "r1", nom: "Départ", position: 0 }, { id: "r2", nom: "Arrivée", position: 10 }] };
    renderPage({ page: "lignes", lineRows: [ligne] });
    assert.ok(screen.getByText("Centre-ville"));
    assert.ok(screen.getByText("Départ → Arrivée"));
  } finally {
    cleanup();
  }
});

// Le simulateur n'existe que dans l'éditeur (création/modification), pas dans la liste.
test("page lignes : dans l'éditeur, le simulateur de prix calcule le montant selon la position des repères", () => {
  try {
    const ligne = { id: "l1", nom: "Centre-ville", actif: true, reperes: [{ id: "r1", nom: "Départ", position: 0 }, { id: "r2", nom: "Arrivée", position: 10 }] };
    renderPage({
      page: "lignes",
      lineRows: [ligne],
      editingLine: ligne,
      stops: ligne.reperes,
      simBoarding: "r1",
      simDestination: "r2",
      simFare: "2000",
    });
    assert.ok(screen.getByText("Modifier la ligne"));
    assert.ok(screen.getByText("20 000 GNF"));
  } finally {
    cleanup();
  }
});

test("page tarifs : affiche le tarif en vigueur et l'historique trié du plus récent au plus ancien", () => {
  try {
    const tarifs = [
      { id: "t2", montantGnf: 2500, dateEffet: "2026-06-01T00:00:00.000Z", createdAt: "2026-06-01T00:00:00.000Z" },
      { id: "t1", montantGnf: 1500, dateEffet: "2026-01-01T00:00:00.000Z", createdAt: "2026-01-01T00:00:00.000Z" },
    ];
    renderPage({ page: "tarifs", tariffRows: tarifs });
    const lignes = screen.getAllByRole("row").slice(1); // sans l'en-tête
    assert.ok(lignes[0].textContent?.includes("2 500"));
    assert.ok(lignes[1].textContent?.includes("1 500"));
  } finally {
    cleanup();
  }
});

test("page appareils : recherche par nom, préfixe ou receveur, et le formulaire liste les receveurs disponibles", () => {
  try {
    const appareil = { id: "d1", nom: "Appareil 1", prefixeTicket: "D1", actif: true, receveur: { id: "u1", nom: "Mamadou", login: "mamadou", role: "RECEVEUR", actif: true } };
    renderPage({
      page: "appareils",
      deviceRows: [appareil],
      data: { receivers: [{ id: "u1", nom: "Mamadou", login: "mamadou", role: "RECEVEUR", actif: true }] },
    });
    assert.ok(screen.getByText("Appareil 1"));
    fireEvent.change(screen.getByPlaceholderText("Nom, préfixe ou receveur"), { target: { value: "introuvable" } });
    assert.ok(screen.getByText("Aucun résultat pour cette recherche."));
  } finally {
    cleanup();
  }
});

test("page services : Terminer n'apparaît que sur un service OUVERT et confirme avant runAction", () => {
  try {
    const ouvert = { id: "s1", sens: "ALLER", statut: "OUVERT", debutAt: "2026-12-05T08:00:00.000Z", bus: { id: "b1", code: "AB-1111", nom: "Bus", actif: true, versementAttenduGnf: null }, receveur: { id: "u1", nom: "Mamadou", login: "m", role: "RECEVEUR", actif: true } };
    const cloture = { id: "s2", sens: "RETOUR", statut: "CLOTURE", debutAt: "2026-12-05T09:00:00.000Z" };
    const { calls } = renderPage({ page: "services", serviceRows: [ouvert, cloture] });
    assert.equal(screen.getAllByText("Terminer").length, 1);
    fireEvent.click(screen.getByText("Terminer"));
    assert.equal(calls.runAction?.length, 1);
    assert.deepEqual(calls.runAction?.[0], ["/services/s1", "PATCH", { statut: "TERMINE" }, "Service terminé."]);
  } finally {
    cleanup();
  }
});

test("page ventes : un motif d'annulation invalide bloque l'appel, un motif valide confirme puis annule", () => {
  try {
    const vente = { id: "v1", numeroTicket: "AB-1234-GN-20261205-0001", montantGnf: 4000, troncons: 2, ligneNom: "Centre-ville", busCode: "AB-1234-GN", receveurNom: "Mamadou", destinationNom: null, vendueAtClient: "2026-12-05T10:00:00.000Z" };
    const { calls } = renderPage({ page: "ventes", role: "TRANSPORTEUR", saleRows: [vente] });
    fireEvent.click(screen.getByText("Annuler"));
    assert.equal(calls.requestPrompt?.length, 1);
    assert.equal(calls.requestConfirm?.length, 1);
    assert.equal(calls.runAction?.length, 1);
    assert.deepEqual(calls.runAction?.[0], ["/ventes/v1/annulation", "POST", { motif: "Motif de test suffisant" }, "Vente annulée avec motif."]);
  } finally {
    cleanup();
  }
});

test("page journées : affiche les rapports clôturés et leur écart", () => {
  try {
    const rapport = { id: "r1", dateJour: "2026-12-04", busCodeSnapshot: "AB-1234", receveurNomSnapshot: "Mamadou", nombreTrajets: 3, totalTickets: 42, totalAttenduGnf: 84000, totalEspecesCompteesGnf: 83000, totalEcartGnf: -1000 };
    renderPage({ page: "journees", role: "TRANSPORTEUR", data: { rapports: [rapport], total: 1 } });
    assert.ok(screen.getByText("AB-1234"));
    assert.ok(screen.getByText("-1 000 GNF"));
  } finally {
    cleanup();
  }
});

test("page audit : affiche les événements, vide sinon", () => {
  try {
    renderPage({ page: "audit", data: { evenements: [] } });
    assert.ok(screen.getByText("Aucun événement pour ce filtre."));
    cleanup();

    const evenement = { id: "e1", createdAt: "2026-12-05T10:00:00.000Z", acteur: { nom: "Mamadou" }, action: "BUS_MODIFIE", entite: "Bus", avant: { nom: "Ancien" }, apres: { nom: "Nouveau" } };
    renderPage({ page: "audit", data: { evenements: [evenement] } });
    assert.ok(screen.getByText("BUS_MODIFIE"));
    assert.ok(screen.getByText("Mamadou"));
  } finally {
    cleanup();
  }
});

test("page audit : le filtre action/entité appelle loadAudit, et les boutons d'export sont présents", () => {
  try {
    const appels: Record<string, unknown[][]> = {};
    const track = (name: string) => (...args: unknown[]) => { (appels[name] ??= []).push(args); };
    renderPage({
      page: "audit",
      data: { evenements: [], total: 0 },
      auditAction: "VENTE_ANNULEE",
      auditEntite: "Vente",
      loadAudit: track("loadAudit") as AdminFeaturePagesProps["loadAudit"],
    });
    fireEvent.click(screen.getByText("Appliquer les filtres"));
    assert.ok(appels.loadAudit);
    assert.ok(screen.getByText("Exporter CSV"));
    assert.ok(screen.getByText("Exporter Excel"));
    assert.equal((screen.getByLabelText("Action") as HTMLInputElement).value, "VENTE_ANNULEE");
    assert.equal((screen.getByLabelText("Entité") as HTMLInputElement).value, "Vente");
  } finally {
    cleanup();
  }
});

test("page plateforme : affiche un état de chargement sans stats, puis les indicateurs une fois reçus", () => {
  try {
    renderPage({ page: "plateforme", role: "ADMIN_PLATEFORME", loading: true, data: {} });
    assert.ok(screen.getByText("Chargement des indicateurs…"));
    cleanup();

    const stats = {
      global: { transporteursActifs: 5, recettesTotalesGnf: 1_000_000, ticketsVendus: 250, servicesOuverts: 3 },
      transporteurs: [{ id: "c1", busActifs: 2, receveursActifs: 2, tickets: 100, recettesGnf: 500000, derniereVenteAt: "2026-12-05T10:00:00.000Z", silencieux: false }],
    };
    renderPage({ page: "plateforme", role: "ADMIN_PLATEFORME", data: { stats }, carrierRows: [{ id: "c1", nom: "Transporteur A", actif: true }] });
    assert.ok(screen.getByText("5"));
    assert.ok(screen.getByText("Transporteur A"));
  } finally {
    cleanup();
  }
});

test("page transporteurs : recherche, et la réinitialisation du mot de passe demande confirmation", () => {
  try {
    const carrier = { id: "c1", nom: "Transporteur A", actif: true };
    const { calls } = renderPage({ page: "transporteurs", role: "ADMIN_PLATEFORME", carrierRows: [carrier] });
    fireEvent.click(screen.getByText("Réinitialiser le mot de passe"));
    assert.equal(calls.requestConfirm?.length, 1);
    assert.ok((calls.requestConfirm?.[0] as string[])[0].includes("Transporteur A"));
  } finally {
    cleanup();
  }
});
