"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { clearSession, restoreSession } from "../services/api.js";
import { formatDate, formatGnf, navForRole, ongletsEquipePourRole, pagesForRole, translateApiError, validateStops } from "../../shared/admin-utils.js";
import { getRapportDetail, getSaleDetail, loadAdminPage, logout as logoutApi, runAdminAction } from "../features/admin/admin.api";
import AdminFeaturePages from "../features/admin/AdminFeaturePages";
import Navbar from "./Navbar";
import { AdminProvider } from "../features/admin/admin-context";
import { SessionsDialog } from "../features/admin/SessionsDialog";
import Dashboard from "../features/admin/dashboard/Dashboard";
import DashboardTransporteur from "../features/admin/dashboard/DashboardTransporteur";
import EquipeEcran from "../features/admin/equipe/EquipeEcran";
import {
  AuditIcon, BusIcon, Button, ClockIcon, ConfirmDialog, DashboardIcon, DeviceIcon, InfoDialog, LogoutIcon,
  MoreIcon, PromptDialog, ReportIcon, RouteIcon, SwapIcon, TeamIcon, TicketIcon, TopbarSlotContext, WalletIcon,
  type ConfirmRequest, type InfoRequest, type PromptRequest,
} from "../features/admin/admin-ui";
import type { AdminSectionData, Bus, Carrier, Data, Device, Line, RapportJournalierDetail, Report, SaleDetail, Service, Session, Stop } from "../features/admin/types";

// Icône par page de la sidebar et de la barre d'onglets mobile (section 6 du cahier des charges
// Équipe/Dashboard) : un point d'extension unique plutôt qu'un switch dupliqué à deux endroits.
const PAGE_ICONS: Record<string, (props: { size?: number }) => React.ReactElement> = {
  dashboard: DashboardIcon,
  bus: BusIcon,
  equipe: TeamIcon,
  lignes: RouteIcon,
  ventes: TicketIcon,
  tarifs: WalletIcon,
  analyse: ClockIcon,
  journees: ReportIcon,
  audit: AuditIcon,
  appareils: DeviceIcon,
  services: SwapIcon,
};
// Barre d'onglets mobile (5 entrées fixes, section 4) : Accueil/Bus/Équipe/Tickets vendus restent
// visibles, le reste (Lignes, Analyse, Rapports journaliers, Journal d'audit, Appareils) va sous « Plus ».
const ONGLETS_MOBILE_PRINCIPAUX = ["dashboard", "bus", "equipe", "ventes"];
// Libellés courts pour la barre mobile (la place y est comptée) ; les autres pages gardent leur libellé
// de sidebar tel quel.
const MOBILE_LABELS: Record<string, string> = { dashboard: "Accueil", ventes: "Tickets" };

const today = new Date().toISOString().slice(0, 10);
const emptyStops: Stop[] = [
  { nom: "", position: 0 },
  { nom: "", position: 1 },
];
// Références stables pour les valeurs de repli (voir sectionData/xRows plus bas) : un littéral `{}`/`[]`
// recréé à chaque rendu casserait la mémoïsation de la valeur du contexte admin (useMemo, voir plus bas)
// dès qu'une page n'a pas telle ou telle clé dans ses données.
const emptySectionData: AdminSectionData = {};
const emptyRows: never[] = [];

// shared/admin-utils.js est du JS non typé : on reconstitue ici la forme exacte de navForRole()
// (page autonome, ou groupe avec ses pages) pour que TypeScript distingue les deux cas.
type NavEntry =
  | { kind: "page"; id: string; label: string }
  | { kind: "group"; id: string; label: string; pages: { id: string; label: string }[] };

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    const code = "code" in error && typeof error.code === "string" ? error.code : undefined;
    return translateApiError(code, error.message);
  }
  return "Une erreur inattendue est survenue.";
}

function MenuIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function CloseIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export default function AdminApp() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [session, setCurrentSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [selectedPage, setSelectedPage] = useState("");
  // Onglet courant de la page Équipe (section 4) : porté dans l'URL (?page=equipe&onglet=…) pour que
  // /equipe/chauffeurs et /equipe/receveurs restent des liens directs, rechargeables et partageables,
  // même si cette appli reste une page unique (pas de route Next par onglet).
  const [equipeOnglet, setEquipeOnglet] = useState("receveurs");
  const [data, setData] = useState<Data>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<Record<string, string>>({});
  const [editingBus, setEditingBus] = useState<Bus | null>(null);
  const [editingLine, setEditingLine] = useState<Line | null>(null);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [showCreateCarrier, setShowCreateCarrier] = useState(false);
  // Même principe que showCreateCarrier (Transporteurs, déjà en place) : le formulaire d'ajout reste
  // masqué tant qu'on n'a pas appuyé sur le bouton de la barre supérieure, cohérent avec Équipe.
  const [showCreateBus, setShowCreateBus] = useState(false);
  const [showCreateLine, setShowCreateLine] = useState(false);
  const [showCreateDevice, setShowCreateDevice] = useState(false);
  const [showCreateService, setShowCreateService] = useState(false);
  const [showTariffForm, setShowTariffForm] = useState(false);
  const [editingCarrier, setEditingCarrier] = useState<Carrier | null>(null);
  const [stops, setStops] = useState<Stop[]>(emptyStops);
  const [validatedNetworkSnapshot, setValidatedNetworkSnapshot] = useState<string | null>(null);
  const [simBoarding, setSimBoarding] = useState("");
  const [simDestination, setSimDestination] = useState("");
  const [simDirection, setSimDirection] = useState<"ALLER" | "RETOUR">("ALLER");
  const [simFare, setSimFare] = useState("2000");
  const [menuOpen, setMenuOpen] = useState(false);
  // Feuille "Plus" de la barre d'onglets mobile (section 4) : regroupe les pages qui n'ont pas de place
  // parmi les 5 onglets fixes (Lignes, Analyse, Rapports journaliers, Journal d'audit, Appareils…).
  const [plusOpen, setPlusOpen] = useState(false);
  // Conteneur DOM dans la topbar où le tableau de bord porte sa salutation via un portail React (voir
  // plus bas) : stocké en état (pas en useRef) pour que son changement déclenche un nouveau rendu une
  // fois le nœud monté, condition nécessaire à createPortal.
  const [topbarSlot, setTopbarSlot] = useState<HTMLDivElement | null>(null);
  const [salesFrom, setSalesFrom] = useState(today);
  const [salesTo, setSalesTo] = useState(today);
  const [salesPage, setSalesPage] = useState(1);
  const [salesBusId, setSalesBusId] = useState("");
  const [salesLineId, setSalesLineId] = useState("");
  const [salesReceiverId, setSalesReceiverId] = useState("");
  const [salesStatus, setSalesStatus] = useState("");
  const [auditAction, setAuditAction] = useState("");
  const [auditEntite, setAuditEntite] = useState("");
  const [saleDetail, setSaleDetail] = useState<SaleDetail | null>(null);
  const [rapportDetail, setRapportDetail] = useState<RapportJournalierDetail | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [promptRequest, setPromptRequest] = useState<PromptRequest | null>(null);
  const [infoRequest, setInfoRequest] = useState<InfoRequest | null>(null);
  const [showSessions, setShowSessions] = useState(false);

  const requestConfirm = useCallback((message: string, onConfirm: () => void) => {
    setConfirmRequest({ message, onConfirm });
  }, []);
  const requestPrompt = useCallback((message: string, onSubmit: (value: string) => void, inputType?: "text" | "password") => {
    setPromptRequest({ message, onSubmit, inputType });
  }, []);
  const requestInfo = useCallback((message: string, password?: string) => {
    setInfoRequest({ message, password });
  }, []);

  const pages = useMemo(() => pagesForRole(session?.utilisateur.role ?? ""), [session]);
  const nav = useMemo(() => navForRole(session?.utilisateur.role ?? "") as NavEntry[], [session]);
  const user = session?.utilisateur;
  // Barre d'onglets mobile (section 4) : jusqu'à 4 onglets fixes parmi ceux auxquels le rôle a droit,
  // plus "Plus" pour le reste (Lignes, Analyse, Rapports journaliers, Journal d'audit, Appareils…).
  const mobileTabs = useMemo(
    () => ONGLETS_MOBILE_PRINCIPAUX.map((id) => pages.find((page) => page.id === id)).filter((page) => page !== undefined),
    [pages],
  );
  const overflowPages = useMemo(
    () => pages.filter((page) => !ONGLETS_MOBILE_PRINCIPAUX.includes(page.id)),
    [pages],
  );
  const networkSnapshot = JSON.stringify({
    nom: form.nom ?? "",
    stops: stops.map(({ nom, position }) => ({ nom, position })),
  });
  const networkValidated = validatedNetworkSnapshot === networkSnapshot;
  const hasUnsavedChanges = editingBus !== null || editingLine !== null || editingDevice !== null || editingCarrier !== null
    || Object.values(form).some((value) => value.trim() !== "")
    || JSON.stringify(stops) !== JSON.stringify(emptyStops);

  const loadPage = useCallback(async (page: string, from = salesFrom, to = salesTo, pageNumber = salesPage) => {
    if (!page) return;
    setLoading(true);
    setError("");
    try {
      const payload = await loadAdminPage({
        page,
        from,
        to,
        pageNumber,
        busId: salesBusId,
        lineId: salesLineId,
        receiverId: salesReceiverId,
        status: salesStatus,
        action: auditAction,
        entite: auditEntite,
        role: user?.role,
      });
      setData((current) => ({ ...current, [page]: payload }));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [auditAction, auditEntite, salesBusId, salesFrom, salesLineId, salesPage, salesReceiverId, salesStatus, salesTo, user]);

  // Toujours la dernière version de loadPage (avec les filtres actuels), mais lue par un effet qui ne
  // doit se redéclencher que sur un changement de page/session — jamais à chaque changement de filtre
  // (voir l'effet suivant : appliquer un filtre reste une action explicite de l'utilisateur, via le
  // bouton « Appliquer les filtres » ou « Actualiser »).
  const loadPageRef = useRef(loadPage);
  useEffect(() => {
    loadPageRef.current = loadPage;
  }, [loadPage]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const saved = await restoreSession() as Session | null;
        if (cancelled) return;
        if (saved?.utilisateur.doitChangerMotDePasse) {
          // Le serveur bloque de toute façon toute autre route tant que ce n'est pas réglé (voir
          // middleware/authenticate.js) : inutile de monter le reste de l'interface avant.
          router.push("/changer-mot-de-passe");
          return;
        } else if (saved) {
          setCurrentSession(saved);
          const allowedPages = pagesForRole(saved.utilisateur.role).map((entry) => entry.id);
          // "utilisateurs" (l'ancienne page "Comptes") n'existe plus : un lien ou un favori qui la
          // référencerait encore retombe sur "Équipe", onglet Receveurs (section 4 du cahier des charges).
          const requestedPageRaw = searchParams.get("page");
          const requestedPage = requestedPageRaw === "utilisateurs" ? "equipe" : requestedPageRaw;
          const initialPage = requestedPage && allowedPages.includes(requestedPage)
            ? requestedPage
            : allowedPages[0] ?? "";
          setSelectedPage(initialPage);
          const requestedOnglet = searchParams.get("onglet");
          const ongletsPermis = ongletsEquipePourRole(saved.utilisateur.role);
          const initialOnglet = requestedPageRaw === "utilisateurs" ? "receveurs"
            : (requestedOnglet && ongletsPermis.includes(requestedOnglet)) ? requestedOnglet
              : equipeOnglet;
          if (initialOnglet !== equipeOnglet) setEquipeOnglet(initialOnglet);
          // Reflète immédiatement la page résolue dans l'URL (même avant tout clic), pour qu'un lien
          // copié juste après la connexion pointe déjà vers la bonne page (section 4).
          if (initialPage) {
            const params = new URLSearchParams();
            params.set("page", initialPage);
            if (initialPage === "equipe") params.set("onglet", initialOnglet);
            router.replace(`${pathname}?${params.toString()}`, { scroll: false });
          }
        } else {
          // La connexion se fait maintenant sur une page dédiée, partagée par tous les rôles
          // sauf l'administrateur plateforme (voir app/page.tsx et app/plateforme/page.tsx).
          router.push("/");
          return;
        }
      } catch (sessionError) {
        if (!cancelled) setError(getErrorMessage(sessionError));
      } finally {
        if (!cancelled) setReady(true);
      }
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!session || !selectedPage) return;
    const timer = window.setTimeout(() => void loadPageRef.current(selectedPage), 0);
    return () => window.clearTimeout(timer);
  }, [session, selectedPage]);

  const setValue = useCallback((key: string, value: string) => setForm((current) => ({ ...current, [key]: value })), []);
  const clearForm = useCallback(() => setForm({}), []);
  const clearNetworkValidation = useCallback(() => setValidatedNetworkSnapshot(null), []);

  const loadSales = useCallback((pageNumber: number, overrideFrom?: string, overrideTo?: string) => {
    void loadPage("ventes", overrideFrom ?? salesFrom, overrideTo ?? salesTo, pageNumber);
  }, [loadPage, salesFrom, salesTo]);

  const loadJournees = useCallback((pageNumber: number) => {
    void loadPage("journees", salesFrom, salesTo, pageNumber);
  }, [loadPage, salesFrom, salesTo]);

  const loadAudit = useCallback((pageNumber: number) => {
    void loadPage("audit", salesFrom, salesTo, pageNumber);
  }, [loadPage, salesFrom, salesTo]);

  // Partagé par les deux pages de l'espace plateforme ("plateforme" et "transporteurs", voir
  // shared/admin-utils.js) : recharge toujours la page actuellement affichée, pas une page figée.
  const loadPlateforme = useCallback((overrideFrom?: string, overrideTo?: string) => {
    void loadPage(selectedPage, overrideFrom ?? salesFrom, overrideTo ?? salesTo);
  }, [loadPage, salesFrom, salesTo, selectedPage]);

  // Pagination générique pour les listes principales qui n'ont pas de filtres propres
  // (bus, lignes, utilisateurs, appareils) : recharge la page actuellement affichée avec le
  // numéro de page demandé.
  const loadPageNumber = useCallback((pageNumber: number) => {
    void loadPage(selectedPage, salesFrom, salesTo, pageNumber);
  }, [loadPage, salesFrom, salesTo, selectedPage]);

  async function logout() {
    setError("");
    try {
      await logoutApi();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      clearSession();
      setCurrentSession(null);
      setData({});
      setSelectedPage("");
      router.push("/");
    }
  }

  const runAction = useCallback(async (path: string, method: "POST" | "PATCH" | "DELETE", body: unknown, success: string, page = selectedPage) => {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const result = await runAdminAction(path, method, body);
      setNotice(success);
      setForm({});
      setEditingBus(null);
      setEditingLine(null);
      setEditingDevice(null);
      setShowCreateCarrier(false);
      setShowCreateBus(false);
      setShowCreateLine(false);
      setShowCreateDevice(false);
      setShowCreateService(false);
      setShowTariffForm(false);
      setEditingCarrier(null);
      setValidatedNetworkSnapshot(null);
      await loadPage(page);
      return result;
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      return undefined;
    } finally {
      setLoading(false);
    }
  }, [loadPage, selectedPage]);

  // Reflète la page (et l'onglet Équipe) courante dans l'URL, pour qu'elle reste un lien direct,
  // rechargeable et partageable (section 4). `replace` (pas `push`) : naviguer dans l'admin ne doit pas
  // empiler une entrée d'historique par clic, seul le lien affiché à un instant donné compte.
  function updateUrl(page: string, onglet?: string) {
    const params = new URLSearchParams();
    params.set("page", page);
    if (page === "equipe" && onglet) params.set("onglet", onglet);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function chooseEquipeOnglet(onglet: string) {
    setEquipeOnglet(onglet);
    updateUrl("equipe", onglet);
  }

  // `onglet` n'est utile que pour "equipe" (ex. depuis les actions rapides du tableau de bord, qui
  // veulent ouvrir directement l'onglet Receveurs) ; sans lui, l'onglet déjà sélectionné est conservé.
  function choosePage(page: string, onglet?: string) {
    setMenuOpen(false);
    if (page === selectedPage && (page !== "equipe" || !onglet || onglet === equipeOnglet)) return;
    const proceed = () => {
      setSelectedPage(page);
      if (page === "equipe" && onglet) setEquipeOnglet(onglet);
      updateUrl(page, page === "equipe" ? (onglet ?? equipeOnglet) : undefined);
      setError("");
      setNotice("");
      setForm({});
      setEditingBus(null);
      setEditingLine(null);
      setEditingDevice(null);
      setShowCreateCarrier(false);
      setShowCreateBus(false);
      setShowCreateLine(false);
      setShowCreateDevice(false);
      setShowCreateService(false);
      setShowTariffForm(false);
      setEditingCarrier(null);
      setStops(emptyStops);
      setValidatedNetworkSnapshot(null);
      setSaleDetail(null);
      setRapportDetail(null);
      // Les filtres par entité sont propres à la page quittée (ex. un filtre « bus » choisi sur
      // Ventes ne doit pas s'appliquer silencieusement à Journées, qui partage le même état) : on les
      // réinitialise à chaque changement de page. La période (salesFrom/salesTo), elle, reste
      // volontairement conservée d'une page à l'autre.
      setSalesBusId("");
      setSalesLineId("");
      setSalesReceiverId("");
      setSalesStatus("");
      setSalesPage(1);
    };
    if (hasUnsavedChanges) {
      requestConfirm("Changer de page ? Les modifications non enregistrées sur cette page seront perdues.", proceed);
    } else {
      proceed();
    }
  }

  const showSaleDetail = useCallback(async (id: string) => {
    setLoading(true);
    setError("");
    try {
      setSaleDetail(await getSaleDetail(id));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  const showRapportDetail = useCallback(async (id: string) => {
    setLoading(true);
    setError("");
    try {
      setRapportDetail(await getRapportDetail(id));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleBusSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = {
      code: form.code?.trim(),
      nom: form.nom?.trim(),
      ...(form.versementAttenduGnf?.trim()
        ? { versementAttenduGnf: Number(form.versementAttenduGnf) }
        : { versementAttenduGnf: null }),
    };
    const submit = () => runAction(
      editingBus ? `/bus/${editingBus.id}` : "/bus",
      editingBus ? "PATCH" : "POST",
      body,
      editingBus ? "Bus modifié." : "Bus créé.",
    );
    if (editingBus) requestConfirm("Confirmer la modification de ce bus ?", () => void submit());
    else await submit();
  }, [editingBus, form, requestConfirm, runAction]);

  const handleLineSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const stopErrors = validateStops(stops);
    if (!form.nom?.trim()) stopErrors.unshift("Le nom de la ligne est obligatoire.");
    if (stopErrors.length) {
      setError(stopErrors.join(" "));
      return;
    }
    if (!networkValidated) {
      setError("Validez le réseau avant d’enregistrer la ligne.");
      return;
    }
    const normalizedStops = stops.map((stop) => ({ nom: stop.nom.trim(), position: Number(stop.position) }));
    const submit = () => runAction(
      editingLine ? `/lignes/${editingLine.id}` : "/lignes",
      editingLine ? "PATCH" : "POST",
      { nom: form.nom.trim(), reperes: normalizedStops },
      editingLine ? "Ligne modifiée." : "Ligne créée.",
    );
    if (editingLine) requestConfirm("Confirmer la modification de la ligne et de ses repères ?", () => void submit());
    else await submit();
  }, [editingLine, form, networkValidated, requestConfirm, runAction, stops]);

  const validateNetwork = useCallback(() => {
    setError("");
    setNotice("");
    const errors = [
      ...(!form.nom?.trim() ? ["Le nom de la ligne est obligatoire."] : []),
      ...validateStops(stops),
    ];
    if (errors.length) {
      setValidatedNetworkSnapshot(null);
      setError(errors.join(" "));
      return;
    }
    setValidatedNetworkSnapshot(networkSnapshot);
    setNotice("Réseau validé : les repères sont cohérents et ordonnés.");
  }, [form, networkSnapshot, stops]);

  const handleTariffSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(form.montantGnf);
    const effectiveDate = form.dateEffet ? new Date(form.dateEffet) : new Date();
    if (!Number.isSafeInteger(amount) || amount <= 0 || Number.isNaN(effectiveDate.getTime())) {
      setError("Saisissez un montant GNF positif et une date d’effet valide.");
      return;
    }
    requestConfirm(
      `Confirmer le nouveau tarif de ${formatGnf(amount)} à partir du ${formatDate(effectiveDate, { dateStyle: "long" })} ?`,
      () => void runAction("/tarifs", "POST", { montantGnf: amount, dateEffet: effectiveDate.toISOString() }, "Nouveau tarif enregistré avec son historique."),
    );
  }, [form, requestConfirm, runAction]);

  const handleDeviceSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = {
      nom: form.nom?.trim(),
      receveurId: form.receveurId || null,
      ...(!editingDevice ? { prefixeTicket: form.prefixeTicket?.trim().toUpperCase() } : {}),
    };
    const submit = () => runAction(
      editingDevice ? `/appareils/${editingDevice.id}` : "/appareils",
      editingDevice ? "PATCH" : "POST",
      body,
      editingDevice ? "Appareil modifié." : "Appareil créé.",
    );
    if (editingDevice) requestConfirm(`Confirmer la modification de ${editingDevice.nom} ?`, () => void submit());
    else await submit();
  }, [editingDevice, form, requestConfirm, runAction]);

  const handleServiceSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAction("/services", "POST", {
      busId: form.busId,
      ligneId: form.ligneId,
      receveurId: form.receveurId,
      sens: form.sens || "ALLER",
      ...(form.appareilId ? { appareilId: form.appareilId } : {}),
    }, "Service ouvert.");
  }, [form, runAction]);

  const handleCarrierSubmit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingCarrier) {
      const id = editingCarrier.id;
      requestConfirm("Confirmer la modification de ce transporteur ?", () => void runAction(`/transporteurs/${id}`, "PATCH", { nom: form.nom?.trim() }, "Transporteur modifié."));
      return;
    }
    const result = await runAction("/transporteurs", "POST", {
      nom: form.nom?.trim(),
      nomPrincipal: form.nomPrincipal?.trim(),
    }, "Transporteur créé.") as { comptePrincipal?: { login?: string; motDePasseGenere?: string } } | undefined;
    const login = result?.comptePrincipal?.login;
    const password = result?.comptePrincipal?.motDePasseGenere;
    if (login && password) {
      requestInfo(`Transporteur créé.\nIdentifiant : ${login}`, password);
    }
  }, [editingCarrier, form, requestConfirm, requestInfo, runAction]);

  const sectionData: AdminSectionData = (data[selectedPage] as AdminSectionData | undefined) ?? emptySectionData;
  const busRows = sectionData.bus ?? emptyRows;
  const lineRows = sectionData.lignes ?? emptyRows;
  const tariffRows = sectionData.tarifs ?? emptyRows;
  const deviceRows = sectionData.appareils ?? emptyRows;
  const serviceRows = sectionData.services ?? emptyRows;
  const saleRows = sectionData.ventes ?? emptyRows;
  const carrierRows = sectionData.transporteurs ?? emptyRows;

  // Mémoïsé : cette valeur est fournie à AdminProvider (contexte React) et consommée par
  // AdminFeaturePages (voir React.memo sur ce composant) — un littéral recréé à chaque rendu
  // forcerait sinon le re-rendu de toute l'UI admin à chaque frappe, même sans changement réel.
  const adminContextValue = useMemo(() => ({
    page: selectedPage,
    role: user?.role ?? "",
    data: sectionData,
    form,
    setValue,
    clearForm,
    loading,
    runAction,
    setError,
    requestConfirm,
    requestPrompt,
    requestInfo,
    busRows,
    lineRows,
    tariffRows,
    deviceRows,
    serviceRows,
    saleRows,
    carrierRows,
    onBusSubmit: handleBusSubmit,
    onLineSubmit: handleLineSubmit,
    onTariffSubmit: handleTariffSubmit,
    onDeviceSubmit: handleDeviceSubmit,
    onServiceSubmit: handleServiceSubmit,
    onCarrierSubmit: handleCarrierSubmit,
    editingBus,
    setEditingBus,
    editingLine,
    setEditingLine,
    editingDevice,
    setEditingDevice,
    showCreateCarrier,
    setShowCreateCarrier,
    showCreateBus,
    setShowCreateBus,
    showCreateLine,
    setShowCreateLine,
    showCreateDevice,
    setShowCreateDevice,
    showCreateService,
    setShowCreateService,
    showTariffForm,
    setShowTariffForm,
    editingCarrier,
    setEditingCarrier,
    stops,
    setStops,
    resetStops: emptyStops,
    networkValidated,
    validateNetwork,
    clearNetworkValidation,
    simBoarding,
    setSimBoarding,
    simDestination,
    setSimDestination,
    simDirection,
    setSimDirection,
    simFare,
    setSimFare,
    today,
    salesFrom,
    setSalesFrom,
    salesTo,
    setSalesTo,
    salesPage,
    setSalesPage,
    salesBusId,
    setSalesBusId,
    salesLineId,
    setSalesLineId,
    salesReceiverId,
    setSalesReceiverId,
    salesStatus,
    setSalesStatus,
    auditAction,
    setAuditAction,
    auditEntite,
    setAuditEntite,
    loadSales,
    loadJournees,
    loadAudit,
    loadPlateforme,
    loadPageNumber,
    saleDetail,
    setSaleDetail,
    showSaleDetail,
    rapportDetail,
    setRapportDetail,
    showRapportDetail,
  }), [
    auditAction, auditEntite, busRows, carrierRows, clearForm, clearNetworkValidation, deviceRows,
    editingBus, editingCarrier, editingDevice, editingLine, form, handleBusSubmit, handleCarrierSubmit,
    handleDeviceSubmit, handleLineSubmit, handleServiceSubmit, handleTariffSubmit, lineRows, loadAudit,
    loadJournees, loadPageNumber, loadPlateforme, loadSales, loading, networkValidated, rapportDetail,
    requestConfirm, requestInfo, requestPrompt, runAction, saleDetail, saleRows, salesBusId, salesFrom,
    salesLineId, salesPage, salesReceiverId, salesStatus, salesTo, sectionData, selectedPage, serviceRows,
    setValue, showCreateBus, showCreateCarrier, showCreateDevice, showCreateLine, showCreateService,
    showRapportDetail, showSaleDetail, showTariffForm, simBoarding, simDestination, simDirection, simFare,
    stops, tariffRows, user, validateNetwork,
  ]);

  if (!ready || !session) return <main className="loading-screen">Chargement…</main>;

  if (!pages.length) {
    return (
      <main className="login-screen">
        <Navbar />
        <div className="login-screen-body">
          <section className="login-card">
            <h1>Accès à l’administration non autorisé</h1>
            <p className="muted">Le rôle « {user?.role} » n’a pas accès à l’administration web.</p>
            <Button variant="quiet" onClick={logout} aria-label="Se déconnecter"><LogoutIcon size={16} /></Button>
          </section>
        </div>
      </main>
    );
  }

  // Libellé affiché en petit au-dessus du titre, dans la topbar (voir PageHeading, admin-ui.tsx) :
  // celui du groupe de menu contenant la page courante (ex. "Équipe", "Réseau"), comme sur la maquette.
  // Une page autonome (sans groupe, ex. le tableau de bord) n'en a pas.
  const currentGroupLabel = nav.find((entry) => entry.kind === "group" && entry.pages.some((entryPage) => entryPage.id === selectedPage))?.label ?? null;

  return (
    <div className="admin-shell">
      <aside className={menuOpen ? "sidebar is-open" : "sidebar"}>
        <div className="sidebar-brand">
          <img src="/magbana-logo.svg" alt="Magbana" className="brand-logo" />
          <small>GESTION · BUS</small>
          <button className="sidebar-close" onClick={() => setMenuOpen(false)} aria-label="Fermer le menu">
            <CloseIcon />
          </button>
        </div>
        <div className="sidebar-caption">ESPACE DE TRAVAIL</div>
        <nav className="main-nav" aria-label="Navigation principale">
          {pages.map((entryPage) => {
            const EntryIcon = PAGE_ICONS[entryPage.id] ?? DashboardIcon;
            return (
              <button key={entryPage.id} className={`nav-item ${selectedPage === entryPage.id ? "active" : ""}`} onClick={() => choosePage(entryPage.id)}>
                <span className="nav-icon"><EntryIcon size={17} /></span>{entryPage.label}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="online-indicator"><i /> Espace sécurisé</div>
          <button className="logout-link" onClick={() => setShowSessions(true)} aria-label="Sessions actives"><DeviceIcon size={14} /></button>
          <button className="logout-link" onClick={logout} aria-label="Se déconnecter"><LogoutIcon size={14} /></button>
          <div className="profile-chip">
            <div className="avatar">{user?.nom?.slice(0, 1).toUpperCase()}</div>
            <div><strong>{user?.nom}</strong><small>{user?.role?.replace("_", " ")}</small></div>
          </div>
        </div>
      </aside>
      {menuOpen && (
        <button className="admin-shell-backdrop" onClick={() => setMenuOpen(false)} aria-label="Fermer le menu" />
      )}

      <main className="main-area">
        {/* Pas de logo/fil d'Ariane (section 6) : chaque page porte déjà son propre titre. Sur le
            tableau de bord, la salutation (date, « Bonjour… », pastille de synchro) est remontée ici
            via un portail (voir DashboardTransporteur) pour former UNE seule bande d'en-tête avec
            l'avatar, comme sur la maquette, au lieu de défiler avec le contenu de la page. */}
        <header className="topbar">
          <button className="topbar-hamburger" onClick={() => setMenuOpen(true)} aria-label="Ouvrir le menu">
            <MenuIcon />
          </button>
          <div className="topbar-page-header" ref={setTopbarSlot} />
          <div className="topbar-right">
            <button
              className="avatar avatar-small topbar-avatar"
              onClick={() => requestConfirm("Se déconnecter ?", logout)}
              aria-label="Se déconnecter"
              title="Se déconnecter"
            >
            <LogoutIcon size={14} />
            </button>
          </div>
        </header>
        <div className="page-content">
         <TopbarSlotContext.Provider value={{ slot: topbarSlot, groupLabel: currentGroupLabel }}>
          {(error || notice) && (
            <div className={`alert ${error ? "alert-error" : "alert-success"}`} role={error ? "alert" : "status"}>
              <span>{error || notice}</span>
              {error && <button className="alert-close" onClick={() => setError("")} aria-label="Fermer">×</button>}
            </div>
          )}
          {loading && <div className="loading-bar"><span /></div>}

          {selectedPage === "dashboard" && (
            <DashboardTransporteur role={user?.role ?? ""} onNavigate={(page, onglet) => choosePage(page, onglet)} />
          )}

          {selectedPage === "equipe" && (
            <EquipeEcran
              role={user?.role ?? ""}
              onglet={equipeOnglet}
              onOngletChange={chooseEquipeOnglet}
              requestConfirm={requestConfirm}
              requestInfo={requestInfo}
              setError={setError}
            />
          )}

          {selectedPage === "analyse" && (
            <Dashboard
              report={sectionData.analyse as Report | undefined}
              buses={sectionData.buses as Bus[] | undefined}
              services={sectionData.services as Service[] | undefined}
              role={user?.role ?? ""}
              from={salesFrom}
              to={salesTo}
              setFrom={setSalesFrom}
              setTo={setSalesTo}
              refresh={(overrideFrom, overrideTo) => void loadPage("analyse", overrideFrom ?? salesFrom, overrideTo ?? salesTo)}
              setError={setError}
              loading={loading}
            />
          )}

          <AdminProvider value={adminContextValue}>
            <AdminFeaturePages />
          </AdminProvider>
          <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
          <PromptDialog request={promptRequest} onClose={() => setPromptRequest(null)} />
          <InfoDialog request={infoRequest} onClose={() => setInfoRequest(null)} />
          {showSessions && <SessionsDialog onClose={() => setShowSessions(false)} />}
         </TopbarSlotContext.Provider>
        </div>
        <footer className="page-footer"><span>Magbana · Billetterie de bus</span><span>Interface d’administration · Accès protégé</span></footer>
      </main>

      <nav className="mobile-tabbar" aria-label="Navigation mobile">
        {mobileTabs.map((page) => {
          const TabIcon = PAGE_ICONS[page.id] ?? DashboardIcon;
          return (
            <button key={page.id} className={`mobile-tab ${selectedPage === page.id ? "active" : ""}`} onClick={() => choosePage(page.id)}>
              <TabIcon size={20} /><span>{MOBILE_LABELS[page.id] ?? page.label}</span>
            </button>
          );
        })}
        {overflowPages.length > 0 && (
          <button className={`mobile-tab ${plusOpen ? "active" : ""}`} onClick={() => setPlusOpen(true)} aria-haspopup="true" aria-expanded={plusOpen}>
            <MoreIcon size={20} /><span>Plus</span>
          </button>
        )}
      </nav>
      {plusOpen && (
        <div className="mobile-sheet-backdrop" role="presentation" onClick={() => setPlusOpen(false)}>
          <div className="mobile-sheet" role="menu" aria-label="Autres pages" onClick={(event) => event.stopPropagation()}>
            <span className="mobile-sheet-handle" />
            {overflowPages.map((page) => (
              <button key={page.id} role="menuitem" className="mobile-sheet-item" onClick={() => { setPlusOpen(false); choosePage(page.id); }}>{page.label}</button>
            ))}
            <button role="menuitem" className="mobile-sheet-item mobile-sheet-logout" onClick={logout}>Se déconnecter</button>
          </div>
        </div>
      )}
    </div>
  );
}
