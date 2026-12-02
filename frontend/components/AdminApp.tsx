"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clearSession, getSession } from "../services/api.js";
import { formatDate, formatGnf, navForRole, pagesForRole, translateApiError, validateStops } from "../../shared/admin-utils.js";
import { getRapportDetail, getSaleDetail, loadAdminPage, logout as logoutApi, runAdminAction } from "../features/admin/admin.api";
import AdminFeaturePages from "../features/admin/AdminFeaturePages";
import Navbar from "./Navbar";
import { AdminProvider } from "../features/admin/admin-context";
import Dashboard from "../features/admin/dashboard/Dashboard";
import { Button, ConfirmDialog, InfoDialog, LogoutIcon, PromptDialog, type ConfirmRequest, type InfoRequest, type PromptRequest } from "../features/admin/admin-ui";
import type { AdminSectionData, Bus, Carrier, Data, Device, Line, RapportJournalierDetail, Report, SaleDetail, Service, Session, Stop } from "../features/admin/types";

const today = new Date().toISOString().slice(0, 10);
const emptyStops: Stop[] = [
  { nom: "", position: 0 },
  { nom: "", position: 1 },
];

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
  const [session, setCurrentSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [selectedPage, setSelectedPage] = useState("");
  const [data, setData] = useState<Data>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<Record<string, string>>({});
  const [editingBus, setEditingBus] = useState<Bus | null>(null);
  const [editingLine, setEditingLine] = useState<Line | null>(null);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [showCreateCarrier, setShowCreateCarrier] = useState(false);
  const [editingCarrier, setEditingCarrier] = useState<Carrier | null>(null);
  const [stops, setStops] = useState<Stop[]>(emptyStops);
  const [validatedNetworkSnapshot, setValidatedNetworkSnapshot] = useState<string | null>(null);
  const [simBoarding, setSimBoarding] = useState("");
  const [simDestination, setSimDestination] = useState("");
  const [simDirection, setSimDirection] = useState<"ALLER" | "RETOUR">("ALLER");
  const [simFare, setSimFare] = useState("2000");
  const [menuOpen, setMenuOpen] = useState(false);
  const [salesFrom, setSalesFrom] = useState(today);
  const [salesTo, setSalesTo] = useState(today);
  const [salesPage, setSalesPage] = useState(1);
  const [salesBusId, setSalesBusId] = useState("");
  const [salesLineId, setSalesLineId] = useState("");
  const [salesReceiverId, setSalesReceiverId] = useState("");
  const [salesStatus, setSalesStatus] = useState("");
  const [saleDetail, setSaleDetail] = useState<SaleDetail | null>(null);
  const [rapportDetail, setRapportDetail] = useState<RapportJournalierDetail | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [promptRequest, setPromptRequest] = useState<PromptRequest | null>(null);
  const [infoRequest, setInfoRequest] = useState<InfoRequest | null>(null);

  function requestConfirm(message: string, onConfirm: () => void) {
    setConfirmRequest({ message, onConfirm });
  }
  function requestPrompt(message: string, onSubmit: (value: string) => void, inputType?: "text" | "password") {
    setPromptRequest({ message, onSubmit, inputType });
  }
  function requestInfo(message: string) {
    setInfoRequest({ message });
  }

  const pages = useMemo(() => pagesForRole(session?.utilisateur.role ?? ""), [session]);
  const nav = useMemo(() => navForRole(session?.utilisateur.role ?? "") as NavEntry[], [session]);
  const user = session?.utilisateur;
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
        role: user?.role,
      });
      setData((current) => ({ ...current, [page]: payload }));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [salesBusId, salesFrom, salesLineId, salesPage, salesReceiverId, salesStatus, salesTo, user]);

  // Toujours la dernière version de loadPage (avec les filtres actuels), mais lue par un effet qui ne
  // doit se redéclencher que sur un changement de page/session — jamais à chaque changement de filtre
  // (voir l'effet suivant : appliquer un filtre reste une action explicite de l'utilisateur, via le
  // bouton « Appliquer les filtres » ou « Actualiser »).
  const loadPageRef = useRef(loadPage);
  useEffect(() => {
    loadPageRef.current = loadPage;
  }, [loadPage]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = getSession() as Session | null;
        if (saved?.utilisateur.doitChangerMotDePasse) {
          // Le serveur bloque de toute façon toute autre route tant que ce n'est pas réglé (voir
          // middleware/authenticate.js) : inutile de monter le reste de l'interface avant.
          router.push("/changer-mot-de-passe");
          return;
        } else if (saved) {
          setCurrentSession(saved);
          const firstPage = pagesForRole(saved.utilisateur.role)[0]?.id ?? "";
          setSelectedPage(firstPage);
        } else {
          // La connexion se fait maintenant sur une page dédiée, partagée par tous les rôles
          // sauf l'administrateur plateforme (voir app/page.tsx et app/plateforme/page.tsx).
          router.push("/");
          return;
        }
      } catch (sessionError) {
        setError(getErrorMessage(sessionError));
      } finally {
        setReady(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!session || !selectedPage) return;
    const timer = window.setTimeout(() => void loadPageRef.current(selectedPage), 0);
    return () => window.clearTimeout(timer);
  }, [session, selectedPage]);

  const setValue = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));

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

  async function runAction(path: string, method: "POST" | "PATCH" | "DELETE", body: unknown, success: string, page = selectedPage) {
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
  }

  function choosePage(page: string) {
    setMenuOpen(false);
    if (page === selectedPage) return;
    const proceed = () => {
      setSelectedPage(page);
      setError("");
      setNotice("");
      setForm({});
      setEditingBus(null);
      setEditingLine(null);
      setEditingDevice(null);
      setShowCreateCarrier(false);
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

  async function showSaleDetail(id: string) {
    setLoading(true);
    setError("");
    try {
      setSaleDetail(await getSaleDetail(id));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function showRapportDetail(id: string) {
    setLoading(true);
    setError("");
    try {
      setRapportDetail(await getRapportDetail(id));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function handleBusSubmit(event: FormEvent<HTMLFormElement>) {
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
  }

  async function handleLineSubmit(event: FormEvent<HTMLFormElement>) {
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
  }

  function validateNetwork() {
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
  }

  async function handleTariffSubmit(event: FormEvent<HTMLFormElement>) {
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
  }

  async function handleUserSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const role = form.role ?? "RECEVEUR";
    const result = await runAction("/utilisateurs", "POST", {
      login: form.login?.trim(),
      nom: form.nom?.trim(),
      role,
      ...(form.telephone?.trim() ? { telephone: form.telephone.trim() } : {}),
      // Un bus attribué permet au receveur d'ouvrir un trajet sans le choisir lui-même.
      ...(role === "RECEVEUR" && form.busId ? { busId: form.busId } : {}),
    }, "Utilisateur créé.") as { utilisateur?: { motDePasseGenere?: string } } | undefined;
    const password = result?.utilisateur?.motDePasseGenere;
    if (password) {
      requestInfo(`Compte créé. Mot de passe généré : ${password}\n\nNotez-le ou transmettez-le maintenant : il ne sera plus jamais affiché.`);
    }
  }

  async function handleDeviceSubmit(event: FormEvent<HTMLFormElement>) {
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
  }

  async function handleServiceSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction("/services", "POST", {
      busId: form.busId,
      ligneId: form.ligneId,
      receveurId: form.receveurId,
      sens: form.sens || "ALLER",
      ...(form.appareilId ? { appareilId: form.appareilId } : {}),
    }, "Service ouvert.");
  }

  async function handleCarrierSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editingCarrier) {
      const id = editingCarrier.id;
      requestConfirm("Confirmer la modification de ce transporteur ?", () => void runAction(`/transporteurs/${id}`, "PATCH", { nom: form.nom?.trim() }, "Transporteur modifié."));
      return;
    }
    const result = await runAction("/transporteurs", "POST", {
      nom: form.nom?.trim(),
      loginPrincipal: form.loginPrincipal?.trim(),
      nomPrincipal: form.nomPrincipal?.trim(),
    }, "Transporteur créé.") as { comptePrincipal?: { motDePasseGenere?: string } } | undefined;
    const password = result?.comptePrincipal?.motDePasseGenere;
    if (password) {
      requestInfo(`Transporteur créé. Mot de passe généré : ${password}\n\nNotez-le ou transmettez-le maintenant : il ne sera plus jamais affiché.`);
    }
  }

  if (!ready || !session) return <main className="loading-screen">Chargement…</main>;

  if (!pages.length) {
    return (
      <main className="login-screen">
        <Navbar />
        <div className="login-screen-body">
          <section className="login-card">
            <h1>Accès à l’administration non autorisé</h1>
            <p className="muted">Le rôle « {user?.role} » n’a pas accès à l’administration web.</p>
            <Button variant="quiet" onClick={logout}>Se déconnecter</Button>
          </section>
        </div>
      </main>
    );
  }

  const currentPage = pages.find((page) => page.id === selectedPage) ?? pages[0];
  const currentGroup = nav.find((entry) => entry.kind === "group" && entry.pages.some((page) => page.id === selectedPage));
  const sectionData: AdminSectionData = (data[selectedPage] as AdminSectionData | undefined) ?? {};
  const busRows = sectionData.bus ?? [];
  const lineRows = sectionData.lignes ?? [];
  const tariffRows = sectionData.tarifs ?? [];
  const userRows = sectionData.utilisateurs ?? [];
  const deviceRows = sectionData.appareils ?? [];
  const serviceRows = sectionData.services ?? [];
  const saleRows = sectionData.ventes ?? [];
  const carrierRows = sectionData.transporteurs ?? [];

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
          {nav.map((entry, index) => {
            if (entry.kind === "page") {
              return (
                <button key={entry.id} className={`nav-item ${selectedPage === entry.id ? "active" : ""}`} onClick={() => choosePage(entry.id)}>
                  <span className="nav-number">{String(index + 1).padStart(2, "0")}</span>{entry.label}
                  {selectedPage === entry.id && <span className="nav-active-mark" />}
                </button>
              );
            }
            const groupActive = entry.pages.some((page) => page.id === selectedPage);
            return (
              <div key={entry.id} className="nav-group">
                <button
                  className={`nav-item ${groupActive ? "active" : ""}`}
                  onClick={() => { if (!groupActive) choosePage(entry.pages[0].id); }}
                >
                  <span className="nav-number">{String(index + 1).padStart(2, "0")}</span>{entry.label}
                  {groupActive && <span className="nav-active-mark" />}
                </button>
                {groupActive && (
                  <div className="nav-subgroup">
                    {entry.pages.map((page) => (
                      <button key={page.id} className={`nav-subitem ${selectedPage === page.id ? "active" : ""}`} onClick={() => choosePage(page.id)}>
                        {page.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="online-indicator"><i /> Espace sécurisé</div>
          {/* <button className="logout-link" onClick={logout}><LogoutIcon /> <span>Se déconnecter</span></button> */}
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
        <header className="topbar">
          <button className="topbar-hamburger" onClick={() => setMenuOpen(true)} aria-label="Ouvrir le menu">
            <MenuIcon />
          </button>
          <div className="topbar-left">
            <img src="/magbana-mark.svg" alt="Magbana" className="topbar-logo" />
            <div className="breadcrumb">
              {currentGroup && <><span>{currentGroup.label}</span><b>/</b></>}
              <strong>{currentPage.label}</strong>
            </div>
          </div>
          <div className="topbar-right">
            <span className="topbar-date">{formatDate(new Date(), { dateStyle: "full" })}</span>
            <span className="avatar avatar-small">{user?.nom?.slice(0, 1).toUpperCase()}</span>
            <button className="topbar-logout" onClick={logout} aria-label="Se déconnecter">
              <LogoutIcon /><span className="topbar-logout-label">Déconnexion</span>
            </button>
          </div>
        </header>
        <div className="page-content">
          {(error || notice) && (
            <div className={`alert ${error ? "alert-error" : "alert-success"}`} role={error ? "alert" : "status"}>
              <span>{error || notice}</span>
              {error && <button className="alert-close" onClick={() => setError("")} aria-label="Fermer">×</button>}
            </div>
          )}
          {loading && <div className="loading-bar"><span /></div>}

          {selectedPage === "dashboard" && (
            <Dashboard
              report={sectionData.dashboard as Report | undefined}
              buses={sectionData.buses as Bus[] | undefined}
              services={sectionData.services as Service[] | undefined}
              role={user?.role ?? ""}
              from={salesFrom}
              to={salesTo}
              setFrom={setSalesFrom}
              setTo={setSalesTo}
              refresh={(overrideFrom, overrideTo) => void loadPage("dashboard", overrideFrom ?? salesFrom, overrideTo ?? salesTo)}
              setError={setError}
              loading={loading}
            />
          )}

          <AdminProvider value={{
            page: selectedPage,
            role: user?.role ?? "",
            data: sectionData,
            form,
            setValue,
            clearForm: () => setForm({}),
            loading,
            runAction,
            setError,
            requestConfirm,
            requestPrompt,
            requestInfo,
            busRows,
            lineRows,
            tariffRows,
            userRows,
            deviceRows,
            serviceRows,
            saleRows,
            carrierRows,
            onBusSubmit: handleBusSubmit,
            onLineSubmit: handleLineSubmit,
            onTariffSubmit: handleTariffSubmit,
            onUserSubmit: handleUserSubmit,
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
            editingCarrier,
            setEditingCarrier,
            stops,
            setStops,
            resetStops: emptyStops,
            networkValidated,
            validateNetwork,
            clearNetworkValidation: () => setValidatedNetworkSnapshot(null),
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
            loadSales: (pageNumber, overrideFrom, overrideTo) => { void loadPage("ventes", overrideFrom ?? salesFrom, overrideTo ?? salesTo, pageNumber); },
            loadJournees: (pageNumber) => { void loadPage("journees", salesFrom, salesTo, pageNumber); },
            // Partagé par les deux pages de l'espace plateforme ("plateforme" et "transporteurs", voir
            // shared/admin-utils.js) : recharge toujours la page actuellement affichée, pas une page figée.
            loadPlateforme: (overrideFrom, overrideTo) => { void loadPage(selectedPage, overrideFrom ?? salesFrom, overrideTo ?? salesTo); },
            // Pagination générique pour les listes principales qui n'ont pas de filtres propres
            // (bus, lignes, utilisateurs, appareils) : recharge la page actuellement affichée avec le
            // numéro de page demandé.
            loadPageNumber: (pageNumber) => { void loadPage(selectedPage, salesFrom, salesTo, pageNumber); },
            saleDetail,
            setSaleDetail,
            showSaleDetail: (id) => { void showSaleDetail(id); },
            rapportDetail,
            setRapportDetail,
            showRapportDetail: (id) => { void showRapportDetail(id); },
          }}>
            <AdminFeaturePages />
          </AdminProvider>
          <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
          <PromptDialog request={promptRequest} onClose={() => setPromptRequest(null)} />
          <InfoDialog request={infoRequest} onClose={() => setInfoRequest(null)} />
        </div>
        <footer className="page-footer"><span>Magbana · Billetterie de bus</span><span>Interface d’administration · Accès protégé</span></footer>
      </main>
    </div>
  );
}
