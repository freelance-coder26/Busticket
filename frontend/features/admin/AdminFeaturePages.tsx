"use client";

import { memo, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { formatDate, formatGnf, simulateFare, translateApiError, validateCancellationReason } from "../../../shared/admin-utils.js";
import { BusIcon, Button, ClockIcon, DatePresets, Empty, Field, FormDialog, PageHeading, Pagination, Panel, PanelTitle, SelectField, Status, SwapIcon, Table, TicketIcon, WalletIcon, useDialogFocusTrap } from "./admin-ui";
import { useAdminContext } from "./admin-context";
import { downloadAuditExport } from "./admin.api";
import { StatCard } from "./dashboard/Dashboard";
import type { Account, AuditEvent, Bus, Carrier, Data, Device, Line, PlatformStats, RapportJournalierDetail, RapportJournalierResume, Sale, SaleDetail, Service, Stop, Tariff } from "./types";

type Props = {
  page: string;
  role: string;
  data: Data;
  form: Record<string, string>;
  setValue: (key: string, value: string) => void;
  clearForm: () => void;
  loading: boolean;
  runAction: (path: string, method: "POST" | "PATCH" | "DELETE", body: unknown, success: string) => Promise<unknown>;
  setError: (message: string) => void;
  requestConfirm: (message: string, onConfirm: () => void) => void;
  requestPrompt: (message: string, onSubmit: (value: string) => void, inputType?: "text" | "password") => void;
  requestInfo: (message: string, password?: string) => void;
  busRows: Bus[];
  lineRows: Line[];
  tariffRows: Tariff[];
  deviceRows: Device[];
  serviceRows: Service[];
  saleRows: Sale[];
  carrierRows: Carrier[];
  onBusSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onLineSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onTariffSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDeviceSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onServiceSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCarrierSubmit: (event: FormEvent<HTMLFormElement>) => void;
  editingBus: Bus | null;
  setEditingBus: (bus: Bus | null) => void;
  editingLine: Line | null;
  setEditingLine: (line: Line | null) => void;
  editingDevice: Device | null;
  setEditingDevice: (device: Device | null) => void;
  showCreateCarrier: boolean;
  setShowCreateCarrier: (value: boolean) => void;
  showCreateBus: boolean;
  setShowCreateBus: (value: boolean) => void;
  showCreateLine: boolean;
  setShowCreateLine: (value: boolean) => void;
  showCreateDevice: boolean;
  setShowCreateDevice: (value: boolean) => void;
  showCreateService: boolean;
  setShowCreateService: (value: boolean) => void;
  showTariffForm: boolean;
  setShowTariffForm: (value: boolean) => void;
  editingCarrier: Carrier | null;
  setEditingCarrier: (carrier: Carrier | null) => void;
  stops: Stop[];
  setStops: Dispatch<SetStateAction<Stop[]>>;
  resetStops: Stop[];
  networkValidated: boolean;
  validateNetwork: () => void;
  clearNetworkValidation: () => void;
  simBoarding: string;
  setSimBoarding: (value: string) => void;
  simDestination: string;
  setSimDestination: (value: string) => void;
  simDirection: "ALLER" | "RETOUR";
  setSimDirection: (value: "ALLER" | "RETOUR") => void;
  simFare: string;
  setSimFare: (value: string) => void;
  today: string;
  salesFrom: string;
  setSalesFrom: (value: string) => void;
  salesTo: string;
  setSalesTo: (value: string) => void;
  salesPage: number;
  setSalesPage: (value: number) => void;
  salesBusId: string;
  setSalesBusId: (value: string) => void;
  salesLineId: string;
  setSalesLineId: (value: string) => void;
  salesReceiverId: string;
  setSalesReceiverId: (value: string) => void;
  salesStatus: string;
  setSalesStatus: (value: string) => void;
  auditAction: string;
  setAuditAction: (value: string) => void;
  auditEntite: string;
  setAuditEntite: (value: string) => void;
  loadSales: (pageNumber: number, from?: string, to?: string) => void;
  loadJournees: (pageNumber: number) => void;
  loadAudit: (pageNumber: number) => void;
  loadPageNumber: (pageNumber: number) => void;
  loadPlateforme: (from?: string, to?: string) => void;
  saleDetail: SaleDetail | null;
  setSaleDetail: (sale: SaleDetail | null) => void;
  showSaleDetail: (id: string) => void;
  rapportDetail: RapportJournalierDetail | null;
  setRapportDetail: (rapport: RapportJournalierDetail | null) => void;
  showRapportDetail: (id: string) => void;
};

export type AdminFeaturePagesProps = Props;

function getSimulationResult(stops: Stop[], boardingStopId: string, destinationStopId: string, direction: "ALLER" | "RETOUR", unitFareGnf: number) {
  try {
    return {
      result: simulateFare({
        stops: stops.map((stop, index) => ({ id: stop.id ?? `editor-${index}`, nom: stop.nom, position: Number(stop.position) })),
        boardingStopId,
        destinationStopId,
        direction,
        unitFareGnf,
      }),
      error: "",
    };
  } catch (error) {
    if (error instanceof Error) {
      const code = "code" in error && typeof error.code === "string" ? error.code : undefined;
      return { result: null, error: translateApiError(code, error.message) };
    }
    return { result: null, error: "Une erreur inattendue est survenue." };
  }
}

// Rendu lisible d'un événement d'audit : avant/apres sont des instantanés JSON hétérogènes selon
// l'entité (Bus, Service, Vente...), donc pas de mise en forme spécifique par type — seuls les champs
// qui changent réellement entre avant et après sont affichés, plutôt que le JSON complet des deux
// côtés (illisible pour un transporteur qui n'est pas développeur).
function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return formatDate(value);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function auditDiffRows(avant: unknown, apres: unknown): Array<{ champ: string; avant: string; apres: string }> {
  const avantChamps = (avant && typeof avant === "object" ? avant : {}) as Record<string, unknown>;
  const apresChamps = (apres && typeof apres === "object" ? apres : {}) as Record<string, unknown>;
  const champs = [...new Set([...Object.keys(avantChamps), ...Object.keys(apresChamps)])];
  return champs
    .filter((champ) => JSON.stringify(avantChamps[champ]) !== JSON.stringify(apresChamps[champ]))
    .map((champ) => ({ champ, avant: formatAuditValue(avantChamps[champ]), apres: formatAuditValue(apresChamps[champ]) }));
}

function AuditDiff({ avant, apres }: { avant: unknown; apres: unknown }) {
  const rows = auditDiffRows(avant, apres);
  if (!rows.length) return <>—</>;
  return (
    <ul className="audit-diff">
      {rows.map((row) => <li key={row.champ}><strong>{row.champ}</strong> : {row.avant} → {row.apres}</li>)}
    </ul>
  );
}

function filterBySearch<T>(rows: T[], search: string, toText: (row: T) => string): T[] {
  const query = search.trim().toLocaleLowerCase("fr-FR");
  if (!query) return rows;
  return rows.filter((row) => toText(row).toLocaleLowerCase("fr-FR").includes(query));
}

function SaleDetailDialog({ sale, onClose }: { sale: SaleDetail; onClose: () => void }) {
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose);
  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog" role="dialog" aria-modal="true" aria-labelledby="sale-detail-title">
        <div className="panel-title"><h2 id="sale-detail-title">Détail du ticket</h2><button className="alert-close" onClick={onClose} aria-label="Fermer">×</button></div>
        <div className="detail-grid">
          <div><span>Numéro</span><strong>{sale.numeroTicket}</strong></div><div><span>Montant</span><strong>{formatGnf(sale.montantGnf)}</strong></div>
          <div><span>Trajet</span><strong>{sale.monteeNom && sale.destinationNom ? `${sale.monteeNom} → ${sale.destinationNom}` : `${sale.troncons} tronçon(s)`}</strong></div><div><span>Tarif par tronçon</span><strong>{formatGnf(sale.prixUnitaireGnf)} × {sale.troncons}</strong></div>
          <div><span>Bus / ligne</span><strong>{sale.busCode} · {sale.ligneNom}</strong></div><div><span>Sens</span><strong>{sale.sens === "ALLER" ? "Aller" : "Retour"}</strong></div>
          <div><span>Vendu par</span><strong>{sale.receveurNom}</strong></div><div><span>Date de vente</span><strong>{formatDate(sale.vendueAtClient)}</strong></div>
          <div><span>Reçu par le serveur</span><strong>{formatDate(sale.recueAtServeur)}</strong></div>{sale.annulation && <div className="detail-wide"><span>Motif d’annulation</span><strong>{sale.annulation.motif}</strong></div>}
        </div>
      </section>
    </div>
  );
}

// Détail figé d'une journée clôturée : purement en lecture, aucune action de modification n'existe
// ici (la clôture n'est déclenchée que depuis l'application receveur, voir cahier des charges).
function RapportDetailDialog({ rapport, onClose }: { rapport: RapportJournalierDetail; onClose: () => void }) {
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose);
  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog" role="dialog" aria-modal="true" aria-labelledby="rapport-detail-title">
        <div className="panel-title"><h2 id="rapport-detail-title">Rapport du {rapport.dateJour}</h2><button className="alert-close" onClick={onClose} aria-label="Fermer">×</button></div>
        <p className="muted">Bus {rapport.busCodeSnapshot} · {rapport.receveurNomSnapshot}</p>
        <Table><thead><tr><th>TRAJET</th><th>DÉBUT → FIN</th><th>TICKETS</th><th>ATTENDU</th><th>COMPTÉ</th><th>ÉCART</th></tr></thead><tbody>
          {rapport.trajets.map((trajet) => (
            <tr key={trajet.serviceId}>
              <td><strong>{trajet.ligneNom}{trajet.terminus ? ` - ${trajet.terminus}` : ""}</strong><small className="table-sub">{trajet.sens === "ALLER" ? "Aller" : "Retour"}</small></td>
              <td>{formatDate(trajet.debutAt, { timeStyle: "short" })} → {trajet.finAt ? formatDate(trajet.finAt, { timeStyle: "short" }) : "—"}</td>
              <td>{trajet.ticketsParPrix.reduce((total, ligne) => total + ligne.tickets, 0)}</td>
              <td>{formatGnf(trajet.totalAttenduGnf)}</td>
              <td>{formatGnf(trajet.especesCompteesGnf)}</td>
              <td><strong className={trajet.ecartGnf < 0 ? "negative" : "positive"}>{formatGnf(trajet.ecartGnf)}</strong></td>
            </tr>
          ))}
        </tbody></Table>
        <div className="detail-grid">
          <div><span>Tickets</span><strong>{rapport.totalTickets}</strong></div>
          <div><span>Total attendu</span><strong>{formatGnf(rapport.totalAttenduGnf)}</strong></div>
          <div><span>Espèces comptées</span><strong>{formatGnf(rapport.totalEspecesCompteesGnf)}</strong></div>
          <div><span>Écart</span><strong className={rapport.totalEcartGnf < 0 ? "negative" : "positive"}>{formatGnf(rapport.totalEcartGnf)}</strong></div>
        </div>
      </section>
    </div>
  );
}

function AdminFeaturePages() {
  const {
    page, role, data, form, setValue, clearForm, loading, runAction, setError, requestConfirm, requestPrompt, requestInfo,
    busRows, lineRows, tariffRows, deviceRows, serviceRows, saleRows, carrierRows,
    onBusSubmit, onLineSubmit, onTariffSubmit, onDeviceSubmit, onServiceSubmit, onCarrierSubmit,
    editingBus, setEditingBus, editingLine, setEditingLine, editingDevice, setEditingDevice,
    showCreateCarrier, setShowCreateCarrier, editingCarrier, setEditingCarrier,
    showCreateBus, setShowCreateBus, showCreateLine, setShowCreateLine,
    showCreateDevice, setShowCreateDevice, showCreateService, setShowCreateService,
    showTariffForm, setShowTariffForm,
    stops, setStops, resetStops, networkValidated, validateNetwork, clearNetworkValidation,
    simBoarding, setSimBoarding, simDestination, setSimDestination, simDirection, setSimDirection, simFare, setSimFare,
    today, salesFrom, setSalesFrom, salesTo, setSalesTo, salesPage, setSalesPage,
    salesBusId, setSalesBusId, salesLineId, setSalesLineId, salesReceiverId, setSalesReceiverId, salesStatus, setSalesStatus,
    auditAction, setAuditAction, auditEntite, setAuditEntite,
    loadSales, loadJournees, loadAudit, loadPageNumber, loadPlateforme, saleDetail, setSaleDetail, showSaleDetail,
    rapportDetail, setRapportDetail, showRapportDetail,
  } = useAdminContext();

  const [busSearch, setBusSearch] = useState("");
  const [lineSearch, setLineSearch] = useState("");
  const [deviceSearch, setDeviceSearch] = useState("");
  const [serviceSearch, setServiceSearch] = useState("");
  const [carrierSearch, setCarrierSearch] = useState("");
  const [auditExportFormat, setAuditExportFormat] = useState<"csv" | "excel" | null>(null);

  const filteredBusRows = filterBySearch(busRows, busSearch, (bus) => `${bus.code} ${bus.nom}`);
  const filteredLineRows = filterBySearch(lineRows, lineSearch, (line) => `${line.nom} ${line.reperes.map((stop) => stop.nom).join(" ")}`);
  const filteredDeviceRows = filterBySearch(deviceRows, deviceSearch, (device) => `${device.nom} ${device.prefixeTicket} ${device.receveur?.nom ?? ""}`);
  const filteredServiceRows = filterBySearch(serviceRows, serviceSearch, (service) => `${service.bus?.code ?? ""} ${service.bus?.nom ?? ""} ${service.ligne?.nom ?? ""} ${service.receveur?.nom ?? ""}`);
  const filteredCarrierRows = filterBySearch(carrierRows, carrierSearch, (carrier) => carrier.nom);

  // Même principe pour le compte principal (rôle TRANSPORTEUR) d'une organisation : voir
  // backend/src/routes/transporteurs.js, PATCH avec reinitialiserMotDePasse.
  async function resetCarrierPassword(carrier: Carrier) {
    const result = await runAction(`/transporteurs/${carrier.id}`, "PATCH", { reinitialiserMotDePasse: true }, "Mot de passe réinitialisé.") as
      { comptePrincipal?: { motDePasseGenere?: string } } | undefined;
    const password = result?.comptePrincipal?.motDePasseGenere;
    if (password) {
      requestInfo(`Nouveau mot de passe du compte principal de ${carrier.nom}.`, password);
    }
  }

  if (page === "bus") {
    const busEditorOpen = showCreateBus || editingBus !== null;
    const closeBusEditor = () => { setShowCreateBus(false); setEditingBus(null); clearForm(); };
    return (
    <>
      <PageHeading
        eyebrow="FLOTTE" title="Gestion des bus" description="Suivez les véhicules et définissez leur versement journalier attendu."
        action={!busEditorOpen && <Button onClick={() => setShowCreateBus(true)}>+ Ajouter un bus</Button>}
      />
      {busEditorOpen && (
        <FormDialog title={editingBus ? "Modifier le bus" : "Ajouter un bus"} onClose={closeBusEditor}>
          <form className="form-grid" onSubmit={onBusSubmit}>
            <Field label="Code du bus" value={form.code ?? ""} onChange={(event) => setValue("code", event.target.value)} required />
            <Field label="Nom / désignation" value={form.nom ?? ""} onChange={(event) => setValue("nom", event.target.value)} required />
            <Field label="Versement attendu / jour (GNF)" type="number" min="1" value={form.versementAttenduGnf ?? ""} onChange={(event) => setValue("versementAttenduGnf", event.target.value)} />
            <div className="form-actions"><Button variant="quiet" type="button" onClick={closeBusEditor}>Annuler</Button><Button type="submit" disabled={loading}>{editingBus ? "Enregistrer" : "Créer le bus"}</Button></div>
          </form>
        </FormDialog>
      )}
      <Panel className="filter-panel"><Field label="Rechercher" placeholder="Code ou nom du bus" value={busSearch} onChange={(event) => setBusSearch(event.target.value)} /></Panel>
      <Panel><PanelTitle title="Parc de bus" count={filteredBusRows.length} />
        {filteredBusRows.length === 0 ? <Empty>{busSearch.trim() ? "Aucun résultat pour cette recherche." : undefined}</Empty> : <Table><thead><tr><th>BUS</th><th>VERSEMENT ATTENDU</th><th>STATUT</th><th /></tr></thead><tbody>
          {filteredBusRows.map((bus) => <tr key={bus.id}>
            <td><strong>{bus.code}</strong><small className="table-sub">{bus.nom}</small></td>
            <td>{bus.versementAttenduGnf == null ? "Non défini" : formatGnf(bus.versementAttenduGnf)}</td>
            <td><Status active={bus.actif} /></td>
            <td className="row-actions">
              <Button variant="quiet" onClick={() => { setEditingBus(bus); setValue("code", bus.code); setValue("nom", bus.nom); setValue("versementAttenduGnf", bus.versementAttenduGnf?.toString() ?? ""); }}>Modifier</Button>
              <Button variant="quiet" onClick={() => requestConfirm(`Confirmer la ${bus.actif ? "désactivation" : "activation"} du bus ${bus.code} ?`, () => void runAction(`/bus/${bus.id}`, "PATCH", { actif: !bus.actif }, bus.actif ? "Bus désactivé." : "Bus activé."))}>{bus.actif ? "Désactiver" : "Activer"}</Button>
              <Button variant="danger" onClick={() => requestConfirm(`Supprimer le bus ${bus.code} ?`, () => void runAction(`/bus/${bus.id}`, "DELETE", undefined, "Bus supprimé."))}>Supprimer</Button>
            </td>
          </tr>)}
        </tbody></Table>}
        <Pagination page={salesPage} total={Number(data.total ?? 0)} pageSize={100} loading={loading} onChange={(next) => { setSalesPage(next); loadPageNumber(next); }} />
      </Panel>
    </>
    );
  }

  if (page === "lignes") {
    const lineEditorOpen = showCreateLine || editingLine !== null;
    const closeLineEditor = () => { setShowCreateLine(false); setEditingLine(null); clearForm(); setStops(resetStops); clearNetworkValidation(); };
    return (
    <>
      <PageHeading
        eyebrow="RÉSEAU" title="Lignes & repères" description="Ordonnez les repères puis simulez un trajet avant d’enregistrer la ligne."
        action={!lineEditorOpen && <Button onClick={() => setShowCreateLine(true)}>+ Nouvelle ligne</Button>}
      />
      {lineEditorOpen && (
        <FormDialog title={editingLine ? "Modifier la ligne" : "Nouvelle ligne"} onClose={closeLineEditor} wide>
        <div className="two-column">
          <Panel>
            <form className="form-stack" onSubmit={onLineSubmit}>
              <Field label="Nom de la ligne" value={form.nom ?? ""} onChange={(event) => setValue("nom", event.target.value)} required />
              <div className="stops-heading"><span>REPÈRES ORDONNÉS</span><button type="button" className="text-button" onClick={() => setStops((current) => [...current, { nom: "", position: current.length ? Number(current[current.length - 1].position) + 1 : 0 }])}>+ Ajouter un repère</button></div>
              <div className="stop-editor">{stops.map((stop, index) => <div className="stop-row" key={`${index}-${stop.id ?? "new"}`}>
                <span className="stop-index">{String(index + 1).padStart(2, "0")}</span>
                <input aria-label={`Nom du repère ${index + 1}`} placeholder="Nom du repère" value={stop.nom} onChange={(event) => setStops((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, nom: event.target.value } : item))} />
                <input aria-label={`Position du repère ${index + 1}`} type="number" step="1" value={stop.position} onChange={(event) => setStops((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, position: event.target.value } : item))} />
                <button className="remove-stop" type="button" aria-label={`Retirer le repère ${index + 1}`} onClick={() => setStops((current) => current.length > 2 ? current.filter((_, itemIndex) => itemIndex !== index) : current)}>×</button>
              </div>)}</div>
              <p className="muted" role="status">{networkValidated ? "Réseau validé. Vous pouvez enregistrer la ligne." : "Validez le réseau après chaque modification avant d’enregistrer."}</p>
              <div className="form-actions">
                <Button variant="quiet" type="button" onClick={validateNetwork} disabled={loading}>Valider le réseau</Button>
                <Button type="submit" disabled={loading || !networkValidated}>{editingLine ? "Enregistrer la ligne" : "Créer la ligne"}</Button>
                <Button variant="quiet" type="button" onClick={closeLineEditor}>Annuler</Button>
              </div>
            </form>
          </Panel>
          <Panel className="simulator-panel">
            <div className="simulator-icon"><SwapIcon size={18} /></div><p className="eyebrow">OUTIL DE CONTRÔLE</p><h2>Simulateur de prix</h2>
            <p className="muted">Le montant est calculé par le module tarifaire partagé avec le backend.</p>
            <div className="form-stack">
              <SelectField label="Sens" value={simDirection} onChange={(event) => setSimDirection(event.target.value as "ALLER" | "RETOUR")}><option value="ALLER">Aller</option><option value="RETOUR">Retour</option></SelectField>
              <SelectField label="Montée" value={simBoarding} onChange={(event) => setSimBoarding(event.target.value)}><option value="">Choisir un repère</option>{stops.map((stop, index) => <option key={index} value={stop.id ?? `editor-${index}`}>{stop.nom || `Repère ${index + 1}`}</option>)}</SelectField>
              <SelectField label="Destination" value={simDestination} onChange={(event) => setSimDestination(event.target.value)}><option value="">Choisir un repère</option>{stops.map((stop, index) => <option key={index} value={stop.id ?? `editor-${index}`}>{stop.nom || `Repère ${index + 1}`}</option>)}</SelectField>
              <Field label="Tarif par tronçon (GNF)" type="number" min="1" value={simFare} onChange={(event) => setSimFare(event.target.value)} />
              <div className="simulator-result">{(() => {
                const { result, error } = getSimulationResult(stops, simBoarding, simDestination, simDirection, Number(simFare));
                return result
                  ? <><span>{result.segments} tronçon{result.segments > 1 ? "s" : ""}</span><strong>{formatGnf(result.amountGnf)}</strong></>
                  : <span className="muted">{error}</span>;
              })()}</div>
            </div>
          </Panel>
        </div>
        </FormDialog>
      )}
      <Panel className="filter-panel"><Field label="Rechercher" placeholder="Nom de ligne ou repère" value={lineSearch} onChange={(event) => setLineSearch(event.target.value)} /></Panel>
      <Panel><PanelTitle title="Lignes configurées" count={filteredLineRows.length} />
        {filteredLineRows.length === 0 ? <Empty>{lineSearch.trim() ? "Aucun résultat pour cette recherche." : undefined}</Empty> : <Table><thead><tr><th>LIGNE</th><th>REPÈRES</th><th>STATUT</th><th /></tr></thead><tbody>{filteredLineRows.map((line) => <tr key={line.id}>
          <td><strong>{line.nom}</strong></td><td>{line.reperes.map((stop) => stop.nom).join(" → ")}</td><td><Status active={line.actif} /></td>
          <td className="row-actions lignes-row-actions">
            <Button variant="quiet" onClick={() => { setEditingLine(line); setValue("nom", line.nom); setStops(line.reperes.map((stop) => ({ ...stop }))); clearNetworkValidation(); }}>Modifier</Button>
            <Button variant="quiet" onClick={() => requestConfirm(`Confirmer la ${line.actif ? "désactivation" : "activation"} de la ligne ${line.nom} ?`, () => void runAction(`/lignes/${line.id}`, "PATCH", { actif: !line.actif }, line.actif ? "Ligne désactivée." : "Ligne activée."))}>{line.actif ? "Désactiver" : "Activer"}</Button>
            <Button variant="danger" onClick={() => requestConfirm(`Supprimer la ligne ${line.nom} ?`, () => void runAction(`/lignes/${line.id}`, "DELETE", undefined, "Ligne supprimée."))}>Supprimer</Button>
          </td>
        </tr>)}</tbody></Table>}
        <Pagination page={salesPage} total={Number(data.total ?? 0)} pageSize={100} loading={loading} onChange={(next) => { setSalesPage(next); loadPageNumber(next); }} />
      </Panel>
    </>
    );
  }

  // Sa propre page, au même niveau que "Tickets vendus" dans la sidebar (pas une sous-section de
  // "Lignes") : réservée au transporteur, comme avant (voir shared/admin-utils.js).
  if (page === "tarifs") return (
    <>
      <PageHeading
        eyebrow="TARIFICATION" title="Tarifs" description="Chaque changement prend effet à la date choisie et conserve l’historique."
        action={!showTariffForm && <Button onClick={() => setShowTariffForm(true)}>+ Programmer un tarif</Button>}
      />
      <Panel className="tariff-current"><span className="eyebrow">TARIF EN VIGUEUR</span><strong>{tariffRows.find((tariff) => new Date(tariff.dateEffet) <= new Date()) ? formatGnf(tariffRows.find((tariff) => new Date(tariff.dateEffet) <= new Date())!.montantGnf) : formatGnf(2000)}</strong><span className="muted">par tronçon</span></Panel>
      {showTariffForm && (
        <FormDialog title="Programmer un nouveau tarif" onClose={() => { setShowTariffForm(false); clearForm(); }}>
          <form className="form-grid" onSubmit={onTariffSubmit}>
            <Field label="Montant par tronçon (GNF)" type="number" min="1" value={form.montantGnf ?? ""} onChange={(event) => setValue("montantGnf", event.target.value)} required />
            <Field label="Date d’effet" type="datetime-local" value={form.dateEffet ?? `${today}T00:00`} onChange={(event) => setValue("dateEffet", event.target.value)} required />
            <div className="form-actions"><Button variant="quiet" type="button" onClick={() => { setShowTariffForm(false); clearForm(); }}>Annuler</Button><Button type="submit" disabled={loading}>Confirmer le nouveau tarif</Button></div>
          </form>
        </FormDialog>
      )}
      <Panel><PanelTitle title="Historique des tarifs" count={tariffRows.length} />
        {tariffRows.length === 0 ? <Empty>Le tarif par défaut est de 2 000 GNF par tronçon.</Empty> : <Table><thead><tr><th>MONTANT</th><th>DATE D’EFFET</th><th>ENREGISTRÉ LE</th></tr></thead><tbody>{tariffRows.map((tariff) => <tr key={tariff.id}><td><strong>{formatGnf(tariff.montantGnf)}</strong></td><td>{formatDate(tariff.dateEffet)}</td><td>{formatDate(tariff.createdAt)}</td></tr>)}</tbody></Table>}
        <Pagination page={salesPage} total={Number(data.total ?? 0)} pageSize={100} loading={loading} onChange={(next) => { setSalesPage(next); loadPageNumber(next); }} />
      </Panel>
    </>
  );

  if (page === "appareils") {
    const deviceEditorOpen = showCreateDevice || editingDevice !== null;
    const closeDeviceEditor = () => { setShowCreateDevice(false); setEditingDevice(null); clearForm(); };
    return (
    <>
      <PageHeading
        eyebrow="ÉQUIPEMENT" title="Appareils" description="Attribuez un préfixe unique à chaque appareil de vente (identifiant interne, sans effet sur la numérotation des tickets)."
        action={!deviceEditorOpen && <Button onClick={() => setShowCreateDevice(true)}>+ Ajouter un appareil</Button>}
      />
      {deviceEditorOpen && (
        <FormDialog title={editingDevice ? "Modifier l’appareil" : "Enregistrer un appareil"} onClose={closeDeviceEditor}>
          <form className="form-grid" onSubmit={onDeviceSubmit}>
            <Field label="Nom de l’appareil" value={form.nom ?? ""} onChange={(event) => setValue("nom", event.target.value)} required />
            {!editingDevice && <Field label="Préfixe de l’appareil (A–Z, 0–9, tiret)" maxLength={12} value={form.prefixeTicket ?? ""} onChange={(event) => setValue("prefixeTicket", event.target.value.toUpperCase())} required />}
            <SelectField label="Receveur attribué (facultatif)" value={form.receveurId ?? ""} onChange={(event) => setValue("receveurId", event.target.value)}><option value="">Non attribué</option>{((data.receivers ?? []) as Account[]).map((receiver) => <option key={receiver.id} value={receiver.id}>{receiver.nom}</option>)}</SelectField>
            <div className="form-actions"><Button variant="quiet" type="button" onClick={closeDeviceEditor}>Annuler</Button><Button type="submit" disabled={loading}>{editingDevice ? "Enregistrer" : "Ajouter l’appareil"}</Button></div>
          </form>
        </FormDialog>
      )}
      <Panel className="filter-panel"><Field label="Rechercher" placeholder="Nom, préfixe ou receveur" value={deviceSearch} onChange={(event) => setDeviceSearch(event.target.value)} /></Panel>
      <Panel><PanelTitle title="Appareils attribués" count={filteredDeviceRows.length} />
        {filteredDeviceRows.length === 0 ? <Empty>{deviceSearch.trim() ? "Aucun résultat pour cette recherche." : undefined}</Empty> : <Table><thead><tr><th>APPAREIL</th><th>PRÉFIXE</th><th>RECEVEUR</th><th>STATUT</th><th /></tr></thead><tbody>{filteredDeviceRows.map((device) => <tr key={device.id}>
          <td><strong>{device.nom}</strong></td><td><span className="code-pill">{device.prefixeTicket}</span></td><td>{device.receveur?.nom ?? "—"}</td><td><Status active={device.actif} /></td>
          <td className="row-actions"><Button variant="quiet" onClick={() => { setEditingDevice(device); setValue("nom", device.nom); setValue("receveurId", device.receveur?.id ?? ""); }}>Modifier</Button><Button variant="quiet" onClick={() => requestConfirm(`Confirmer la ${device.actif ? "désactivation" : "activation"} de ${device.nom} ?`, () => void runAction(`/appareils/${device.id}`, "PATCH", { actif: !device.actif }, device.actif ? "Appareil désactivé." : "Appareil activé."))}>{device.actif ? "Désactiver" : "Activer"}</Button></td>
        </tr>)}</tbody></Table>}
        <Pagination page={salesPage} total={Number(data.total ?? 0)} pageSize={100} loading={loading} onChange={(next) => { setSalesPage(next); loadPageNumber(next); }} />
      </Panel>
    </>
    );
  }

  if (page === "services") {
    const serviceEditorOpen = showCreateService;
    const closeServiceEditor = () => { setShowCreateService(false); clearForm(); };
    return (
    <>
      <PageHeading
        eyebrow="EXPLOITATION" title="Services" description="Affectez un bus, une ligne, un receveur et le sens de circulation."
        action={!serviceEditorOpen && <Button onClick={() => setShowCreateService(true)}>+ Ouvrir un service</Button>}
      />
      {serviceEditorOpen && (
        <FormDialog title="Ouvrir un service" onClose={closeServiceEditor}>
          <form className="form-grid" onSubmit={onServiceSubmit}>
            <SelectField label="Bus" value={form.busId ?? ""} onChange={(event) => setValue("busId", event.target.value)} required><option value="">Choisir un bus</option>{((data.availableBuses ?? []) as Bus[]).filter((bus) => bus.actif).map((bus) => <option key={bus.id} value={bus.id}>{bus.code} · {bus.nom}</option>)}</SelectField>
            <SelectField label="Ligne" value={form.ligneId ?? ""} onChange={(event) => setValue("ligneId", event.target.value)} required><option value="">Choisir une ligne</option>{((data.availableLines ?? []) as Line[]).filter((line) => line.actif).map((line) => <option key={line.id} value={line.id}>{line.nom}</option>)}</SelectField>
            <SelectField label="Receveur" value={form.receveurId ?? ""} onChange={(event) => setValue("receveurId", event.target.value)} required><option value="">Choisir un receveur</option>{((data.availableUsers ?? []) as Account[]).filter((account) => account.role === "RECEVEUR" && account.actif).map((receiver) => <option key={receiver.id} value={receiver.id}>{receiver.nom}</option>)}</SelectField>
            <SelectField label="Sens" value={form.sens ?? "ALLER"} onChange={(event) => setValue("sens", event.target.value)}><option value="ALLER">Aller</option><option value="RETOUR">Retour</option></SelectField>
            {role === "TRANSPORTEUR" && <SelectField label="Appareil (facultatif)" value={form.appareilId ?? ""} onChange={(event) => setValue("appareilId", event.target.value)}><option value="">Sans appareil attribué</option>{((data.availableDevices ?? []) as Device[]).filter((device) => device.actif).map((device) => <option key={device.id} value={device.id}>{device.nom} · {device.prefixeTicket}</option>)}</SelectField>}
            <div className="form-actions"><Button variant="quiet" type="button" onClick={closeServiceEditor}>Annuler</Button><Button type="submit" disabled={loading}>Ouvrir le service</Button></div>
          </form>
        </FormDialog>
      )}
      <Panel className="filter-panel"><Field label="Rechercher" placeholder="Bus, ligne ou receveur" value={serviceSearch} onChange={(event) => setServiceSearch(event.target.value)} /></Panel>
      <Panel><PanelTitle title="Services enregistrés" count={filteredServiceRows.length} />
        {filteredServiceRows.length === 0 ? <Empty>{serviceSearch.trim() ? "Aucun résultat pour cette recherche." : undefined}</Empty> : <Table><thead><tr><th>OUVERTURE</th><th>BUS / LIGNE</th><th>RECEVEUR</th><th>SENS</th><th>STATUT</th><th /></tr></thead><tbody>{filteredServiceRows.map((service) => <tr key={service.id}>
          <td>{formatDate(service.debutAt)}</td><td><strong>{service.bus?.code ?? "—"}</strong><small className="table-sub">{service.ligne?.nom ?? "—"}</small></td><td>{service.receveur?.nom ?? "—"}</td><td>{service.sens === "ALLER" ? "Aller" : "Retour"}</td>
          <td><span className={`status ${service.statut === "OUVERT" ? "status-active" : "status-inactive"}`}>{service.statut === "OUVERT" ? "Ouvert" : service.statut === "CLOTURE" ? "Clôturé" : "Terminé"}</span></td><td>{service.statut === "OUVERT" && <Button variant="quiet" onClick={() => requestConfirm("Terminer ce service ?", () => void runAction(`/services/${service.id}`, "PATCH", { statut: "TERMINE" }, "Service terminé."))}>Terminer</Button>}</td>
        </tr>)}</tbody></Table>}
        <Pagination page={salesPage} total={Number(data.total ?? 0)} pageSize={100} loading={loading} onChange={(next) => { setSalesPage(next); loadPageNumber(next); }} />
      </Panel>
    </>
    );
  }

  if (page === "ventes") return (
    <>
      <PageHeading eyebrow="ACTIVITÉ" title="Tickets vendus" description="Consultez les tickets émis. Une annulation conserve le ticket et requiert un motif." />
      <Panel className="filter-panel sales-filters">
        <Field label="Du" type="date" value={salesFrom} onChange={(event) => setSalesFrom(event.target.value)} />
        <Field label="Au" type="date" value={salesTo} onChange={(event) => setSalesTo(event.target.value)} />
        <DatePresets onSelect={(newFrom, newTo) => { setSalesFrom(newFrom); setSalesTo(newTo); setSalesPage(1); loadSales(1, newFrom, newTo); }} />
        {(role === "TRANSPORTEUR" || role === "GESTIONNAIRE") && <>
          <SelectField label="Bus" value={salesBusId} onChange={(event) => setSalesBusId(event.target.value)}><option value="">Tous les bus</option>{((data.availableBuses ?? []) as Bus[]).map((bus) => <option key={bus.id} value={bus.id}>{bus.code}</option>)}</SelectField>
          <SelectField label="Ligne" value={salesLineId} onChange={(event) => setSalesLineId(event.target.value)}><option value="">Toutes les lignes</option>{((data.availableLines ?? []) as Line[]).map((line) => <option key={line.id} value={line.id}>{line.nom}</option>)}</SelectField>
          <SelectField label="Receveur" value={salesReceiverId} onChange={(event) => setSalesReceiverId(event.target.value)}><option value="">Tous les receveurs</option>{((data.availableUsers ?? []) as Account[]).filter((account) => account.role === "RECEVEUR").map((receiver) => <option key={receiver.id} value={receiver.id}>{receiver.nom}</option>)}</SelectField>
        </>}
        <SelectField label="Statut" value={salesStatus} onChange={(event) => setSalesStatus(event.target.value)}><option value="">Toutes les ventes</option><option value="false">Non annulées</option><option value="true">Annulées</option></SelectField>
        <Button variant="quiet" onClick={() => { setSalesPage(1); loadSales(1); }}>Appliquer les filtres</Button><span className="filter-count">{String(data.total ?? 0)} résultat(s)</span>
      </Panel>
      <Panel><PanelTitle title="Tickets" count={saleRows.length} />
        {saleRows.length === 0 ? <Empty>Aucune vente pour cette période.</Empty> : <Table><thead><tr><th>TICKET / DATE</th><th>TRAJET</th><th>BUS / RECEVEUR</th><th>MONTANT</th><th>STATUT</th><th /></tr></thead><tbody>{saleRows.map((sale) => <tr key={sale.id}>
          <td><strong>{sale.numeroTicket}</strong><small className="table-sub">{formatDate(sale.vendueAtClient)}</small></td><td>{sale.ligneNom}<small className="table-sub">{sale.destinationNom ? `→ ${sale.destinationNom} · ` : ""}{sale.troncons} tronçon(s)</small></td>
          <td>{sale.busCode}<small className="table-sub">{sale.receveurNom}</small></td><td><strong>{formatGnf(sale.montantGnf)}</strong></td><td>{sale.annulation ? <span className="status status-inactive">Annulée</span> : <span className="status status-active">Valide</span>}</td>
          <td className="row-actions"><Button variant="quiet" onClick={() => showSaleDetail(sale.id)}>Détail</Button>{!sale.annulation && role === "TRANSPORTEUR" && <Button variant="danger" onClick={() => requestPrompt("Motif obligatoire de l’annulation du ticket :", (reason) => {
            const reasonError = validateCancellationReason(reason);
            if (reasonError) { setError(reasonError); return; }
            requestConfirm(`Confirmer l’annulation du ticket ${sale.numeroTicket} ?`, () => void runAction(`/ventes/${sale.id}/annulation`, "POST", { motif: reason.trim() }, "Vente annulée avec motif."));
          })}>Annuler</Button>}</td>
        </tr>)}</tbody></Table>}
        {Number(data.total ?? 0) > 50 && <div className="pagination">
          <Button variant="quiet" disabled={salesPage <= 1 || loading} onClick={() => { const next = salesPage - 1; setSalesPage(next); loadSales(next); }}>← Précédent</Button>
          <span>Page {salesPage} sur {Math.ceil(Number(data.total) / 50)}</span>
          <Button variant="quiet" disabled={salesPage >= Math.ceil(Number(data.total) / 50) || loading} onClick={() => { const next = salesPage + 1; setSalesPage(next); loadSales(next); }}>Suivant →</Button>
        </div>}
      </Panel>
      {saleDetail && <SaleDetailDialog sale={saleDetail} onClose={() => setSaleDetail(null)} />}
    </>
  );

  if (page === "journees") {
    const rapportRows = (data.rapports ?? []) as RapportJournalierResume[];
    return (
      <>
        <PageHeading eyebrow="CAISSE" title="Rapports journaliers" description="Instantanés figés par les receveurs à la clôture de leur journée : tickets, total attendu, espèces comptées et écart. Lecture seule — la clôture se fait depuis l’application receveur." />
        {(role === "TRANSPORTEUR" || role === "GESTIONNAIRE") && (
          <Panel className="filter-panel">
            <SelectField label="Bus" value={salesBusId} onChange={(event) => setSalesBusId(event.target.value)}><option value="">Tous les bus</option>{((data.availableBuses ?? []) as Bus[]).map((bus) => <option key={bus.id} value={bus.id}>{bus.code}</option>)}</SelectField>
            <SelectField label="Receveur" value={salesReceiverId} onChange={(event) => setSalesReceiverId(event.target.value)}><option value="">Tous les receveurs</option>{((data.availableUsers ?? []) as Account[]).filter((account) => account.role === "RECEVEUR").map((receiver) => <option key={receiver.id} value={receiver.id}>{receiver.nom}</option>)}</SelectField>
            <Button variant="quiet" onClick={() => { setSalesPage(1); loadJournees(1); }}>Appliquer les filtres</Button>
          </Panel>
        )}
        <Panel><PanelTitle title="Journées clôturées" count={Number(data.total ?? rapportRows.length)} />
          {rapportRows.length === 0 ? <Empty>Aucune journée clôturée pour ce filtre.</Empty> : <Table><thead><tr><th>JOUR</th><th>BUS / RECEVEUR</th><th>TRAJETS</th><th>TICKETS</th><th>ATTENDU</th><th>COMPTÉ</th><th>ÉCART</th><th /></tr></thead><tbody>{rapportRows.map((rapport) => <tr key={rapport.id}>
            <td><strong>{rapport.dateJour}</strong></td>
            <td>{rapport.busCodeSnapshot}<small className="table-sub">{rapport.receveurNomSnapshot}</small></td>
            <td>{rapport.nombreTrajets}</td>
            <td>{rapport.totalTickets}</td>
            <td>{formatGnf(rapport.totalAttenduGnf)}</td>
            <td>{formatGnf(rapport.totalEspecesCompteesGnf)}</td>
            <td><strong className={rapport.totalEcartGnf < 0 ? "negative" : "positive"}>{formatGnf(rapport.totalEcartGnf)}</strong></td>
            <td className="row-actions"><Button variant="quiet" onClick={() => showRapportDetail(rapport.id)}>Détail</Button></td>
          </tr>)}</tbody></Table>}
          {Number(data.total ?? 0) > 50 && <div className="pagination">
            <Button variant="quiet" disabled={salesPage <= 1 || loading} onClick={() => { const next = salesPage - 1; setSalesPage(next); loadJournees(next); }}>← Précédent</Button>
            <span>Page {salesPage} sur {Math.ceil(Number(data.total) / 50)}</span>
            <Button variant="quiet" disabled={salesPage >= Math.ceil(Number(data.total) / 50) || loading} onClick={() => { const next = salesPage + 1; setSalesPage(next); loadJournees(next); }}>Suivant →</Button>
          </div>}
        </Panel>
        {rapportDetail && <RapportDetailDialog rapport={rapportDetail} onClose={() => setRapportDetail(null)} />}
      </>
    );
  }

  if (page === "audit") {
    const events = (data.evenements ?? []) as AuditEvent[];
    async function exportAudit(format: "csv" | "excel") {
      setAuditExportFormat(format);
      try {
        await downloadAuditExport(salesFrom, salesTo, auditAction, auditEntite, format);
      } catch (exportError) {
        setError(exportError instanceof Error ? exportError.message : "L’export a échoué.");
      } finally {
        setAuditExportFormat(null);
      }
    }
    return <><PageHeading eyebrow="CONTRÔLE" title="Journal d’audit" description="Historique en lecture seule des changements et actions sensibles." />
      <Panel className="filter-panel">
        <Field label="Du" type="date" value={salesFrom} onChange={(event) => setSalesFrom(event.target.value)} />
        <Field label="Au" type="date" value={salesTo} onChange={(event) => setSalesTo(event.target.value)} />
        <DatePresets onSelect={(newFrom, newTo) => { setSalesFrom(newFrom); setSalesTo(newTo); setSalesPage(1); loadAudit(1); }} />
        <Field label="Action" placeholder="ex. VENTE_ANNULEE" value={auditAction} onChange={(event) => setAuditAction(event.target.value)} />
        <Field label="Entité" placeholder="ex. Vente" value={auditEntite} onChange={(event) => setAuditEntite(event.target.value)} />
        <Button variant="quiet" onClick={() => { setSalesPage(1); loadAudit(1); }} disabled={loading}>Appliquer les filtres</Button>
        <span className="filter-count">{String(data.total ?? 0)} résultat(s)</span>
        <Button variant="quiet" onClick={() => void exportAudit("csv")} disabled={loading || auditExportFormat !== null}>
          {auditExportFormat === "csv" ? "Export CSV…" : "Exporter CSV"}
        </Button>
        <Button variant="quiet" onClick={() => void exportAudit("excel")} disabled={loading || auditExportFormat !== null}>
          {auditExportFormat === "excel" ? "Export Excel…" : "Exporter Excel"}
        </Button>
      </Panel>
      <Panel><PanelTitle title="Événements" count={events.length} />
        {!events.length ? <Empty>Aucun événement pour ce filtre.</Empty> : <Table><thead><tr><th>DATE</th><th>AUTEUR</th><th>ACTION</th><th>ENTITÉ</th><th>CHAMPS MODIFIÉS</th></tr></thead><tbody>{events.map((event) => <tr key={event.id}><td>{formatDate(event.createdAt)}</td><td>{event.acteur?.nom ?? "—"}</td><td><span className="code-pill">{event.action}</span></td><td>{event.entite}</td><td className="audit-values"><AuditDiff avant={event.avant} apres={event.apres} /></td></tr>)}</tbody></Table>}
        <Pagination page={salesPage} total={Number(data.total ?? 0)} pageSize={50} loading={loading} onChange={(next) => { setSalesPage(next); loadAudit(next); }} />
      </Panel>
    </>;
  }

  if (page === "plateforme") {
    const platformStats = data.stats as PlatformStats | undefined;
    const statsByCarrier = new Map((platformStats?.transporteurs ?? []).map((row) => [row.id, row]));
    return (
      <>
        <PageHeading eyebrow="MAGBANA" title="Vue d’ensemble" description="Indicateurs agrégés de l’ensemble des transporteurs de la plateforme." />
        <Panel className="filter-panel dashboard-filter">
          <span className="filter-label">PÉRIODE</span>
          <Field label="Du" type="date" value={salesFrom} onChange={(event) => setSalesFrom(event.target.value)} />
          <Field label="Au" type="date" value={salesTo} onChange={(event) => setSalesTo(event.target.value)} />
          <DatePresets onSelect={(newFrom, newTo) => { setSalesFrom(newFrom); setSalesTo(newTo); loadPlateforme(newFrom, newTo); }} />
          <Button variant="quiet" onClick={() => loadPlateforme()} disabled={loading}>Actualiser ↻</Button>
        </Panel>
        {!platformStats ? <Panel><Empty>{loading ? "Chargement des indicateurs…" : "Les indicateurs ne sont pas disponibles."}</Empty></Panel> : (
          <>
            <div className="stats-grid">
              <StatCard label="Transporteurs actifs" value={platformStats.global.transporteursActifs.toString()} note="Sur l’ensemble de la plateforme" icon={<BusIcon />} tone="blue" />
              <StatCard label="Recettes de la période" value={formatGnf(platformStats.global.recettesTotalesGnf)} note="Tous transporteurs confondus" icon={<WalletIcon />} tone="green" />
              <StatCard label="Tickets vendus" value={platformStats.global.ticketsVendus.toLocaleString("fr-FR")} note="Ventes non annulées" icon={<TicketIcon />} tone="violet" />
              <StatCard label="Services ouverts" value={platformStats.global.servicesOuverts.toString()} note="Actuellement, tous transporteurs" icon={<ClockIcon />} tone="gold" />
            </div>
            <Panel><PanelTitle title="Détail par transporteur" count={carrierRows.length} />
              {carrierRows.length === 0 ? <Empty /> : <Table><thead><tr><th>ORGANISATION</th><th>BUS ACTIFS</th><th>RECEVEURS ACTIFS</th><th>TICKETS</th><th>RECETTES</th><th>DERNIÈRE VENTE</th><th>ACTIVITÉ</th><th>STATUT</th></tr></thead><tbody>{carrierRows.map((carrier) => {
                const stats = statsByCarrier.get(carrier.id);
                return <tr key={carrier.id}>
                  <td><strong>{carrier.nom}</strong></td>
                  <td>{stats?.busActifs ?? "—"}</td>
                  <td>{stats?.receveursActifs ?? "—"}</td>
                  <td>{stats?.tickets ?? "—"}</td>
                  <td>{stats ? formatGnf(stats.recettesGnf) : "—"}</td>
                  <td>{stats?.derniereVenteAt ? formatDate(stats.derniereVenteAt) : "Aucune vente"}</td>
                  <td>{!carrier.actif ? "—" : stats?.silencieux ? <span className="status status-warning">Silencieux</span> : <span className="status status-active">Actif</span>}</td>
                  <td><Status active={carrier.actif} /></td>
                </tr>;
              })}</tbody></Table>}
            </Panel>
          </>
        )}
      </>
    );
  }

  if (page === "transporteurs") {
    const editorOpen = showCreateCarrier || editingCarrier !== null;
    return (
      <>
        <PageHeading
          eyebrow="MAGBANA" title="Transporteurs"
          description="Gérez les transporteurs et leur compte principal. Chaque transporteur reste cloisonné côté serveur."
          action={!editorOpen && <Button onClick={() => setShowCreateCarrier(true)}>+ Nouveau transporteur</Button>}
        />
        {editorOpen && (
          <FormDialog title={editingCarrier ? "Modifier le transporteur" : "Nouveau transporteur"} onClose={() => { setShowCreateCarrier(false); setEditingCarrier(null); clearForm(); }}>
            <form className="form-grid" onSubmit={onCarrierSubmit}>
              <Field label="Nom du transporteur" value={form.nom ?? ""} onChange={(event) => setValue("nom", event.target.value)} required />
              {!editingCarrier && (
                <>
                  <Field label="Nom du compte principal" value={form.nomPrincipal ?? ""} onChange={(event) => setValue("nomPrincipal", event.target.value)} required />
                  <p className="muted">L’identifiant et le mot de passe sont générés automatiquement et affichés une seule fois à la création.</p>
                </>
              )}
              <div className="form-actions">
                <Button variant="quiet" type="button" onClick={() => { setShowCreateCarrier(false); setEditingCarrier(null); clearForm(); }}>Annuler</Button>
                <Button type="submit" disabled={loading}>{editingCarrier ? "Enregistrer" : "Créer le transporteur"}</Button>
              </div>
            </form>
          </FormDialog>
        )}
        <Panel className="filter-panel"><Field label="Rechercher" placeholder="Nom du transporteur" value={carrierSearch} onChange={(event) => setCarrierSearch(event.target.value)} /></Panel>
        <Panel><PanelTitle title="Transporteurs" count={filteredCarrierRows.length} />
          {filteredCarrierRows.length === 0 ? <Empty>{carrierSearch.trim() ? "Aucun résultat pour cette recherche." : undefined}</Empty> : <Table><thead><tr><th>ORGANISATION</th><th>STATUT</th><th /></tr></thead><tbody>{filteredCarrierRows.map((carrier) => (
            <tr key={carrier.id}>
              <td><strong>{carrier.nom}</strong><small className="table-sub">{carrier.id}</small></td>
              <td><Status active={carrier.actif} /></td>
              <td className="row-actions">
                <Button variant="quiet" onClick={() => { setShowCreateCarrier(false); setEditingCarrier(carrier); setValue("nom", carrier.nom); }}>Modifier</Button>
                <Button variant="quiet" onClick={() => requestConfirm(`Réinitialiser le mot de passe du compte principal de ${carrier.nom} ? Un nouveau mot de passe sera généré.`, () => void resetCarrierPassword(carrier))}>Réinitialiser le mot de passe</Button>
                <Button variant="quiet" onClick={() => requestConfirm(`Confirmer la ${carrier.actif ? "désactivation" : "activation"} de ${carrier.nom} ?`, () => void runAction(`/transporteurs/${carrier.id}`, "PATCH", { actif: !carrier.actif }, carrier.actif ? "Transporteur désactivé." : "Transporteur activé."))}>{carrier.actif ? "Désactiver" : "Activer"}</Button>
              </td>
            </tr>
          ))}</tbody></Table>}
          <Pagination page={salesPage} total={Number(data.total ?? 0)} pageSize={100} loading={loading} onChange={(next) => { setSalesPage(next); loadPageNumber(next); }} />
        </Panel>
      </>
    );
  }

  return null;
}

// Ne consomme que useAdminContext() (aucune prop) : sans memo(), React re-rendrait quand même ce
// composant à chaque rendu d'AdminApp, puisque <AdminFeaturePages /> est écrit en ligne par son parent
// — la mémoïsation de la valeur du contexte (voir AdminApp.tsx) ne suffirait pas seule.
export default memo(AdminFeaturePages);
