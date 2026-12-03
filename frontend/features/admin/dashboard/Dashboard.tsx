"use client";

import { useState, type ReactNode } from "react";
import { formatDate, formatGnf } from "../../../../shared/admin-utils.js";
import { downloadSalesExport } from "../admin.api";
import { BusIcon, Button, ClockIcon, DatePresets, Empty, Field, Panel, PanelTitle, PageHeading, Table, TicketIcon, WalletIcon } from "../admin-ui";
import type { ActiveService, Bus, Report, ReportGroup, Service } from "../types";

function formatElapsedMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

function TrendBadge({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  if (pct === 0) return <span className="stat-trend">= 0 % vs période précédente</span>;
  const positive = pct > 0;
  return (
    <span className={`stat-trend ${positive ? "positive" : "negative"}`}>
      {positive ? "▲" : "▼"} {Math.abs(pct)} % vs période précédente
    </span>
  );
}

type DashboardProps = {
  report?: Report;
  buses?: Bus[];
  services?: Service[];
  role: string;
  from: string;
  to: string;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
  refresh: (from?: string, to?: string) => void;
  setError: (message: string) => void;
  loading: boolean;
};

function BreakdownPanel({ title, rows, label }: { title: string; rows: ReportGroup[]; label: string }) {
  return (
    <Panel>
      <PanelTitle title={title} count={rows.length} />
      {!rows.length ? <Empty>Aucune donnée sur la période choisie.</Empty> : (
        <Table>
          <thead><tr><th>{label}</th><th>TICKETS</th><th>RECETTES NETTES</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.cle}>
            <td><strong>{row.cle}</strong></td>
            <td>{row.tickets.toLocaleString("fr-FR")}</td>
            <td>{formatGnf(row.recettesGnf)}</td>
          </tr>)}</tbody>
        </Table>
      )}
    </Panel>
  );
}

export function StatCard({ label, value, note, icon, tone, trend }: {
  label: string;
  value: string;
  note: string;
  icon: ReactNode;
  tone: "blue" | "gold" | "violet" | "green";
  trend?: ReactNode;
}) {
  return (
    <article className={`stat-card tone-${tone}`}>
      <div className="stat-top"><span>{label}</span><span className="stat-icon">{icon}</span></div>
      <strong className="stat-value">{value}</strong>
      <span className="stat-note">{note}{trend}</span>
    </article>
  );
}

export default function Dashboard({
  report,
  buses,
  services,
  role,
  from,
  to,
  setFrom,
  setTo,
  refresh,
  setError,
  loading,
}: DashboardProps) {
  const [exportingFormat, setExportingFormat] = useState<"csv" | "excel" | null>(null);
  const total = report?.total;
  const busCount = buses?.length ?? 0;
  const currentServices = services?.filter((service) => service.statut === "OUVERT").length ?? 0;
  const silentServices = report?.servicesActifs?.filter((service) => service.silencieux) ?? [];
  const busBreakdown = new Map((report?.parBus ?? []).map((row) => [row.cle, {
    ...row,
    versementAttenduGnf: 0,
    ecartGnf: 0,
    ecartPct: null as number | null,
  }]));
  for (const variance of report?.ecartsParBus ?? []) {
    const current = busBreakdown.get(variance.busCode) ?? {
      cle: variance.busCode,
      tickets: 0,
      recettesGnf: 0,
      versementAttenduGnf: 0,
      ecartGnf: 0,
      ecartPct: null as number | null,
    };
    busBreakdown.set(variance.busCode, {
      ...current,
      versementAttenduGnf: variance.versementAttenduGnf,
      ecartGnf: variance.ecartGnf,
      ecartPct: variance.ecartPct,
    });
  }
  const sortedBusBreakdown = [...busBreakdown.values()].sort((a, b) => a.ecartGnf - b.ecartGnf);
  const totalLigneRecettesGnf = report?.parLigne?.reduce((sum, row) => sum + row.recettesGnf, 0) ?? 0;
  const ligneBreakdown = [...(report?.parLigne ?? [])]
    .map((row) => ({
      ...row,
      panierMoyenGnf: row.tickets > 0 ? Math.round(row.recettesGnf / row.tickets) : 0,
      partPct: totalLigneRecettesGnf > 0 ? Math.round((row.recettesGnf / totalLigneRecettesGnf) * 100) : 0,
    }))
    .sort((a, b) => b.recettesGnf - a.recettesGnf);

  async function exportSales(format: "csv" | "excel") {
    setExportingFormat(format);
    try {
      await downloadSalesExport(from, to, format);
    } catch (error) {
      setError(error instanceof Error ? error.message : "L’export a échoué.");
    } finally {
      setExportingFormat(null);
    }
  }

  return (
    <>
      <PageHeading eyebrow="VUE D’ENSEMBLE" title="Analyse de période" description="Indicateurs détaillés sur une période choisie : écarts par bus, services actifs, export CSV/Excel." />
      <Panel className="filter-panel dashboard-filter">
        <span className="filter-label">PÉRIODE</span>
        <Field label="Du" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <Field label="Au" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        <DatePresets onSelect={(newFrom, newTo) => { setFrom(newFrom); setTo(newTo); refresh(newFrom, newTo); }} />
        <Button variant="quiet" onClick={() => refresh()} disabled={loading}>Actualiser ↻</Button>
        <Button variant="quiet" onClick={() => void exportSales("csv")} disabled={loading || exportingFormat !== null}>
          {exportingFormat === "csv" ? "Export CSV…" : "Exporter CSV"}
        </Button>
        <Button variant="quiet" onClick={() => void exportSales("excel")} disabled={loading || exportingFormat !== null}>
          {exportingFormat === "excel" ? "Export Excel…" : "Exporter Excel"}
        </Button>
      </Panel>
      {!report ? <Panel><Empty>{loading ? "Chargement des indicateurs…" : "Les indicateurs ne sont pas disponibles."}</Empty></Panel> : (
        <>
          <div className="stats-grid">
            <StatCard label="Bus enregistrés" value={role === "TRANSPORTEUR" ? busCount.toString() : "—"} note={role === "TRANSPORTEUR" ? "Flotte totale" : "Non disponible pour ce rôle"} icon={<BusIcon />} tone="blue" />
            <StatCard
              label="Services en cours"
              value={role === "TRANSPORTEUR" ? currentServices.toString() : "—"}
              note={role === "TRANSPORTEUR"
                ? (silentServices.length > 0 ? `Services ouverts · ${silentServices.length} silencieux` : "Services ouverts")
                : "Non disponible pour ce rôle"}
              icon={<ClockIcon />}
              tone="gold"
            />
            <StatCard
              label="Tickets vendus"
              value={(total?.tickets ?? 0).toLocaleString("fr-FR")}
              note={`${total?.ventesAnnulees ?? 0} annulation(s)`}
              icon={<TicketIcon />}
              tone="violet"
              trend={<TrendBadge pct={total?.ticketsVariationPct ?? null} />}
            />
            <StatCard
              label="Recettes de la période"
              value={formatGnf(total?.recettesGnf ?? 0)}
              note="Ventes non annulées"
              icon={<WalletIcon />}
              tone="green"
              trend={<TrendBadge pct={total?.recettesVariationPct ?? null} />}
            />
          </div>
          <div className="dashboard-grid">
            <Panel className="revenue-panel">
              <PanelTitle title="Recettes par jour" count={report.parJour?.length ?? 0} />
              {!report.parJour?.length ? <Empty>Aucune recette sur la période choisie.</Empty> : (
                <div className="revenue-list">{report.parJour.map((day, index) => {
                  const peak = Math.max(1, ...report.parJour.map((item) => item.recettesGnf));
                  return <div className="revenue-row" key={day.cle}><div className="revenue-day"><span>{String(index + 1).padStart(2, "0")}</span><strong>{day.cle}</strong></div><div className="revenue-track"><span style={{ width: `${Math.max(3, day.recettesGnf / peak * 100)}%` }} /></div><strong className="revenue-amount">{formatGnf(day.recettesGnf)}</strong></div>;
                })}</div>
              )}
            </Panel>
            <Panel className="summary-panel">
              <p className="eyebrow">RÉSUMÉ DE LA PÉRIODE</p>
              <h2>Votre activité</h2>
              <div className="summary-item"><span>Recettes nettes</span><strong>{formatGnf(total?.recettesGnf ?? 0)}</strong></div>
              <div className="summary-item"><span>Versement attendu</span><strong>{formatGnf(total?.versementAttenduGnf ?? 0)}</strong></div>
              <div className="summary-item summary-gap"><span>Écart constaté</span><strong>{formatGnf(total?.ecartGnf ?? 0)}</strong></div>
              <div className="summary-item"><span>Annulations</span><strong>{total?.ventesAnnulees ?? 0}</strong></div>
              <p className="summary-footnote">Les ventes annulées sont exclues des recettes. Les rapports restent filtrés sur votre transporteur.</p>
            </Panel>
          </div>
          <Panel><PanelTitle title="Détail des recettes par bus" count={sortedBusBreakdown.length} />
            {!sortedBusBreakdown.length ? <Empty>Aucune recette sur la période choisie.</Empty> : <Table><thead><tr><th>BUS</th><th>TICKETS</th><th>RECETTES NETTES</th><th>VERSEMENT ATTENDU</th><th>ÉCART</th><th>ÉCART %</th></tr></thead><tbody>{sortedBusBreakdown.map((bus) => <tr key={bus.cle}><td><strong>{bus.cle}</strong></td><td>{bus.tickets}</td><td>{formatGnf(bus.recettesGnf)}</td><td>{bus.versementAttenduGnf ? formatGnf(bus.versementAttenduGnf) : "—"}</td><td><strong className={bus.ecartGnf < 0 ? "negative" : "positive"}>{bus.versementAttenduGnf ? formatGnf(bus.ecartGnf) : "—"}</strong></td><td><strong className={bus.ecartPct !== null && bus.ecartPct < 0 ? "negative" : "positive"}>{bus.ecartPct !== null ? `${bus.ecartPct} %` : "—"}</strong></td></tr>)}</tbody></Table>}
          </Panel>
          <Panel>
            <PanelTitle title="Services actifs" count={report.servicesActifs?.length ?? 0} />
            {!report.servicesActifs?.length ? <Empty>Aucun service ouvert actuellement.</Empty> : (
              <Table><thead><tr><th>BUS</th><th>LIGNE</th><th>RECEVEUR</th><th>DEPUIS</th><th>DERNIÈRE VENTE</th><th>STATUT</th></tr></thead>
                <tbody>{report.servicesActifs.map((service: ActiveService) => (
                  <tr key={`${service.busCode}-${service.receveur}-${service.debutAt}`}>
                    <td><strong>{service.busCode}</strong></td>
                    <td>{service.ligneNom}</td>
                    <td>{service.receveur}</td>
                    <td>{formatDate(service.debutAt)}</td>
                    <td>{service.derniereVenteAt ? formatDate(service.derniereVenteAt) : "Aucune vente reçue"}</td>
                    <td>{service.silencieux
                      ? <span className="status status-warning">Silencieux · {formatElapsedMinutes(service.minutesDepuisDerniereVente)}</span>
                      : <span className="status status-active">Actif</span>}
                    </td>
                  </tr>
                ))}</tbody>
              </Table>
            )}
          </Panel>
          <div className="dashboard-breakdowns">
            <Panel>
              <PanelTitle title="Recettes par ligne" count={ligneBreakdown.length} />
              {!ligneBreakdown.length ? <Empty>Aucune recette sur la période choisie.</Empty> : (
                <Table><thead><tr><th>LIGNE</th><th>TICKETS</th><th>RECETTES NETTES</th><th>PANIER MOYEN</th><th>PART DU TOTAL</th></tr></thead>
                  <tbody>{ligneBreakdown.map((row) => (
                    <tr key={row.cle}>
                      <td><strong>{row.cle}</strong></td>
                      <td>{row.tickets.toLocaleString("fr-FR")}</td>
                      <td>{formatGnf(row.recettesGnf)}</td>
                      <td>{formatGnf(row.panierMoyenGnf)}</td>
                      <td>{row.partPct} %</td>
                    </tr>
                  ))}</tbody>
                </Table>
              )}
            </Panel>
            <BreakdownPanel title="Recettes par receveur" rows={report.parReceveur ?? []} label="RECEVEUR" />
            <Panel>
              <PanelTitle title="Annulations par receveur" count={report.annulationsParReceveur?.length ?? 0} />
              {!report.annulationsParReceveur?.length ? <Empty>Aucune annulation sur la période choisie.</Empty> : (
                <Table><thead><tr><th>RECEVEUR</th><th>VENTES ANNULÉES</th></tr></thead>
                  <tbody>{report.annulationsParReceveur.map((row) => <tr key={row.receveur}><td><strong>{row.receveur}</strong></td><td>{row.annulations}</td></tr>)}</tbody>
                </Table>
              )}
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
