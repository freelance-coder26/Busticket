"use client";

// Nouveau tableau de bord transporteur (section 5 du cahier des charges Équipe/Dashboard) : un aperçu
// du jour, distinct de l'ancien tableau de bord détaillé par période (conservé sous "Analyse de
// période", voir Dashboard.tsx). Autonome comme EquipeEcran : charge ses propres données sur
// GET /dashboard plutôt que de passer par le mécanisme de page générique d'AdminApp.
import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { apiRequest } from "../../../services/api.js";
import { formatDate, formatGnf } from "../../../../shared/admin-utils.js";
import { BusIcon, Button, Empty, Panel, TeamIcon, TicketIcon, TopbarSlotContext, WalletIcon } from "../admin-ui";
import type { DashboardData, EvenementActivite } from "../types";

type Props = {
  role: string;
  onNavigate: (page: string, onglet?: string) => void;
};

const PERIODES = [7, 30, 90] as const;
// Partagée entre le donut (Donut) et sa légende, pour que la couleur d'un segment et celle de son
// libellé ne puissent jamais diverger.
const DONUT_COULEURS = ["var(--navy)", "var(--mint)", "var(--gold)", "#7AA6E0", "#C7CDD9"];

function minutesDepuis(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
}

// Pas de bibliothèque de date relative dans ce projet (voir shared/admin-utils.js) : une fonction
// minimale suffit pour « il y a X min/h ».
function ilYA(iso: string): string {
  const minutes = minutesDepuis(iso);
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const heures = Math.floor(minutes / 60);
  const reste = minutes % 60;
  return reste === 0 ? `il y a ${heures} h` : `il y a ${heures} h ${reste} min`;
}

function libelleEvenement(evenement: EvenementActivite): { titre: string; detail: string } {
  const bus = evenement.busCode && evenement.ligneNom ? `${evenement.ligneNom} - ${evenement.busCode}` : (evenement.ligneNom ?? evenement.busCode ?? "");
  switch (evenement.type) {
    case "TRAJET_OUVERT":
      return { titre: `Trajet ouvert · ${bus}`, detail: `Bus ${evenement.busCode} · R-${evenement.receveur ?? "—"}` };
    case "TRAJET_CLOTURE":
      return { titre: `Trajet clôturé · ${bus}`, detail: evenement.receveur ?? "" };
    case "ECART_CONSTATE":
      return { titre: `Écart constaté · ${bus}`, detail: evenement.receveur ?? "" };
    case "RECEVEUR_CONNECTE":
      return { titre: "Receveur connecté", detail: evenement.receveur ?? "" };
    default:
      return { titre: "Activité", detail: "" };
  }
}

function EcartBadge({ ecartGnf }: { ecartGnf: number }) {
  const positif = ecartGnf >= 0;
  return (
    <span className={`ecart-pill ${positif ? "positive" : "negative"}`}>
      écart {positif && ecartGnf > 0 ? "+" : ""}{ecartGnf.toLocaleString("fr-FR")}
    </span>
  );
}

function EvolutionChart({ jours }: { jours: DashboardData["evolutionRecettes"] }) {
  if (!jours.length) return null;
  const largeur = 100;
  const hauteur = 36;
  const max = Math.max(1, ...jours.map((jour) => jour.recettesGnf));
  const pas = jours.length > 1 ? largeur / (jours.length - 1) : 0;
  const points = jours.map((jour, index) => {
    const x = index * pas;
    const y = hauteur - (jour.recettesGnf / max) * (hauteur - 4) - 2;
    return { x, y, jour };
  });
  const chemin = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(" ");
  const aire = `${chemin} L${points.at(-1)!.x.toFixed(2)},${hauteur} L0,${hauteur} Z`;
  const dernier = points.at(-1)!;
  return (
    <svg viewBox={`0 0 ${largeur} ${hauteur}`} className="db-chart-svg" preserveAspectRatio="none" role="img" aria-label="Évolution des recettes sur la période">
      <path d={aire} className="db-chart-area" />
      <path d={chemin} className="db-chart-line" />
      <circle cx={dernier.x} cy={dernier.y} r="2.2" className="db-chart-dot" />
    </svg>
  );
}

function Donut({ repartition }: { repartition: DashboardData["repartitionRecettes"] }) {
  const total = repartition.reduce((somme, ligne) => somme + ligne.recettesGnf, 0);
  // Décalage cumulé de chaque segment, précalculé plutôt que muté pendant le rendu (voir la règle
  // react-hooks/immutability : un rendu doit rester une fonction pure de ses props/état).
  const departs: number[] = [];
  repartition.reduce((cumul, ligne) => { departs.push(cumul); return cumul + ligne.pourcentage; }, 0);
  return (
    <div className="db-donut-wrap">
      <svg viewBox="0 0 42 42" className="db-donut" role="img" aria-label="Répartition des recettes par ligne, aujourd’hui">
        <circle cx="21" cy="21" r="15.9" className="db-donut-track" />
        {repartition.map((ligne, index) => (
          <circle
            key={ligne.ligne}
            cx="21" cy="21" r="15.9"
            fill="none"
            stroke={DONUT_COULEURS[index % DONUT_COULEURS.length]}
            strokeWidth="6"
            pathLength={100}
            strokeDasharray={`${ligne.pourcentage} ${100 - ligne.pourcentage}`}
            strokeDashoffset={-departs[index]}
            transform="rotate(-90 21 21)"
          />
        ))}
      </svg>
      <div className="db-donut-center">
        <strong>{formatGnf(total)}</strong>
      </div>
    </div>
  );
}

export default function DashboardTransporteur({ role, onNavigate }: Props) {
  const { slot: headerSlot } = useContext(TopbarSlotContext);
  const [periode, setPeriode] = useState<(typeof PERIODES)[number]>(7);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let annule = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      apiRequest<DashboardData>(`/dashboard?periode=${periode}`)
        .then((result) => { if (!annule) setData(result); })
        .catch((requestError) => { if (!annule) setError(requestError instanceof Error ? requestError.message : "Le tableau de bord n’a pas pu être chargé."); })
        .finally(() => { if (!annule) setLoading(false); });
    }, 0);
    return () => { annule = true; window.clearTimeout(timer); };
  }, [periode]);

  if (loading && !data) return <Panel><Empty>Chargement du tableau de bord…</Empty></Panel>;
  if (error) return <Panel><Empty>{error}</Empty></Panel>;
  if (!data) return null;

  const derniereSynchroMinutes = data.derniereSynchroAt ? minutesDepuis(data.derniereSynchroAt) : null;
  const synchroRecente = derniereSynchroMinutes !== null && derniereSynchroMinutes <= 15;

  // La salutation vit dans la topbar (AdminApp), pas dans le contenu défilant : un portail la rend dans
  // le nœud que celle-ci expose, pour former une seule bande d'en-tête avec l'avatar (comme la
  // maquette), sans dupliquer les données déjà chargées ici.
  const greeting = (
    <div className="db-greeting">
      <div>
        <p className="db-date">{formatDate(new Date(), { dateStyle: "full" })}</p>
        <h2>Bonjour, {data.transporteur.nom}</h2>
      </div>
      <span className={`sync-pill ${synchroRecente ? "sync-recent" : "sync-stale"}`}>
        <i />
        {derniereSynchroMinutes === null ? "Aucune synchro reçue" : `Dernière synchro : ${ilYA(data.derniereSynchroAt!)}`}
      </span>
    </div>
  );

  return (
    <div className="db-shell">
      {headerSlot ? createPortal(greeting, headerSlot) : greeting}

      <div className="db-kpis">
        <Panel className="db-kpi">
          <div className="db-kpi-icon"><BusIcon size={18} /></div>
          <span className="db-kpi-label">Bus actifs</span>
          <strong className="db-kpi-value">{data.kpis.busActifs}</strong>
          <span className="db-kpi-note">sur {data.kpis.totalBus} bus</span>
        </Panel>
        <Panel className="db-kpi">
          <div className="db-kpi-icon"><TeamIcon size={18} /></div>
          <span className="db-kpi-label">Receveurs en service</span>
          <strong className="db-kpi-value">{data.kpis.receveursEnService}</strong>
          <span className="db-kpi-note">sur {data.kpis.totalReceveurs} receveurs</span>
        </Panel>
        <Panel className="db-kpi db-kpi-highlight">
          <div className="db-kpi-icon"><WalletIcon size={18} /></div>
          <span className="db-kpi-label">Recettes du jour</span>
          <strong className="db-kpi-value">{formatGnf(data.kpis.recettesDuJourGnf)}</strong>
          {data.kpis.recettesVariationPct !== null && (
            <span className={`db-kpi-trend ${data.kpis.recettesVariationPct >= 0 ? "positive" : "negative"}`}>
              {data.kpis.recettesVariationPct >= 0 ? "▲" : "▼"} {Math.abs(data.kpis.recettesVariationPct)} % par rapport à hier
            </span>
          )}
        </Panel>
        <Panel className="db-kpi">
          <div className="db-kpi-icon"><TicketIcon size={18} /></div>
          <span className="db-kpi-label">Tickets vendus</span>
          <strong className="db-kpi-value">{data.kpis.ticketsVendusDuJour.toLocaleString("fr-FR")}</strong>
          <span className="db-kpi-note">Prix moyen : {formatGnf(data.kpis.prixMoyenGnf)}</span>
        </Panel>
      </div>

      <div className="db-grid">
        <Panel className="db-chart-panel">
          <div className="db-panel-head">
            <div>
              <h2>Évolution des recettes</h2>
              <p className="muted">Recettes par jour, en GNF</p>
            </div>
            <div className="period-tabs" role="tablist" aria-label="Période">
              {PERIODES.map((valeur) => (
                <button key={valeur} role="tab" aria-selected={periode === valeur} className={`period-tab ${periode === valeur ? "active" : ""}`} onClick={() => setPeriode(valeur)}>
                  {valeur} jours
                </button>
              ))}
            </div>
          </div>
          <EvolutionChart jours={data.evolutionRecettes} />
          <div className="db-chart-axis">
            <span>{data.evolutionRecettes[0]?.cle}</span>
            <span>{data.evolutionRecettes.at(-1)?.cle}</span>
          </div>
        </Panel>

        <Panel>
          <h2>Top bus du jour</h2>
          <p className="muted">Classés par recette</p>
          {data.topBus.length === 0 ? <Empty>Aucune vente aujourd’hui.</Empty> : (
            <div className="db-topbus-list">
              {data.topBus.map((bus, index) => {
                const max = data.topBus[0]?.recettesGnf || 1;
                return (
                  <div key={bus.code} className="db-topbus-row">
                    <span className="db-topbus-rank">{index + 1}</span>
                    <div className="db-topbus-info">
                      <strong>{bus.nom}</strong>
                      <small>{bus.code} · {bus.tickets} tickets</small>
                      <div className="db-topbus-track"><span style={{ width: `${Math.max(6, (bus.recettesGnf / max) * 100)}%` }} /></div>
                    </div>
                    <strong className="db-topbus-amount">{formatGnf(bus.recettesGnf)}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <div className="db-grid">
        <Panel>
          <h2>Activité récente</h2>
          {data.activiteRecente.length === 0 ? <Empty>Aucune activité aujourd’hui.</Empty> : (
            <ul className="db-activity-list">
              {data.activiteRecente.slice(0, 5).map((evenement, index) => {
                const { titre, detail } = libelleEvenement(evenement);
                return (
                  <li key={`${evenement.type}-${evenement.at}-${index}`} className={`db-activity-item ${evenement.type === "ECART_CONSTATE" ? "is-alert" : ""}`}>
                    <i className={`db-activity-dot ${evenement.type === "ECART_CONSTATE" ? "dot-orange" : evenement.type === "TRAJET_OUVERT" ? "dot-blue" : "dot-green"}`} />
                    <div className="db-activity-body">
                      <strong>{titre}</strong>
                      <small>{detail}</small>
                    </div>
                    {evenement.ecartGnf !== undefined && <EcartBadge ecartGnf={evenement.ecartGnf} />}
                    <span className="db-activity-time">{ilYA(evenement.at)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel>
          <h2>Répartition des recettes</h2>
          <p className="muted">Par ligne, aujourd’hui</p>
          {data.repartitionRecettes.length === 0 ? <Empty>Aucune recette aujourd’hui.</Empty> : (
            <div className="db-donut-panel">
              <Donut repartition={data.repartitionRecettes} />
              <ul className="db-donut-legend">
                {data.repartitionRecettes.map((ligne, index) => (
                  <li key={ligne.ligne}>
                    <i style={{ background: DONUT_COULEURS[index % DONUT_COULEURS.length] }} />
                    <span>{ligne.ligne}</span>
                    <strong>{ligne.pourcentage} %</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>

      <Panel>
        <h2>Actions rapides</h2>
        <div className="db-quickactions">
          {role === "TRANSPORTEUR" && <Button onClick={() => onNavigate("bus")}>+ Ajouter un bus</Button>}
          {role === "TRANSPORTEUR" && <Button variant="quiet" onClick={() => onNavigate("equipe", "receveurs")}>Ajouter un receveur</Button>}
          <Button variant="quiet" onClick={() => onNavigate("ventes")}>Tickets vendus</Button>
          <Button variant="quiet" onClick={() => onNavigate("journees")}>Rapport du jour</Button>
        </div>
      </Panel>
    </div>
  );
}
