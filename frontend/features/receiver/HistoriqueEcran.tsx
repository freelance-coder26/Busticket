import { useState } from "react";
import { formatGnf } from "../../../shared/admin-utils.js";
import type { StoredSale } from "./types";

// Un trajet chargé peut accumuler plusieurs centaines de tickets en fin de journée : tout afficher
// d'un coup ralentit le rendu sur les téléphones d'entrée de gamme utilisés sur le terrain. On
// n'affiche donc qu'un lot à la fois, agrandi à la demande — l'état se réinitialise naturellement à
// chaque fois que cet écran est remonté (voir app/receveur/page.tsx, rendu conditionné par `page`).
const LOT_INITIAL = 20;

// Historique des ventes du trajet en cours : relecture, réimpression et relance de synchronisation —
// jamais de modification, aucune édition de vente n'existe dans le cahier des charges.
export default function HistoriqueEcran({
  currentSales, hasConfig, printerBusy, printerConnected, onRetrySale, onReprintSale,
}: {
  currentSales: StoredSale[];
  hasConfig: boolean;
  printerBusy: boolean;
  printerConnected: boolean;
  onRetrySale: (sale: StoredSale) => void;
  onReprintSale: (sale: StoredSale) => void;
}) {
  const [nombreAffiche, setNombreAffiche] = useState(LOT_INITIAL);
  const salesAffichees = currentSales.slice(0, nombreAffiche);
  return (
    <section className="receiver-card">
      {currentSales.length ? <div className="receiver-history">{salesAffichees.map((sale) => (
        <article key={sale.data.clientVenteId}>
          <div><strong>{sale.data.numeroTicket}</strong><span>{new Date(sale.data.vendueAtClient).toLocaleString("fr-FR")}</span></div>
          <div><strong>{formatGnf(sale.data.montantGnf)}</strong><span>{sale.data.troncons} tronçon(s)</span><span>{sale.status === "SYNCED" ? "Synchronisée" : sale.status === "REJECTED" ? `Refusée : ${sale.message}` : "En attente"}</span></div>
          {sale.serverResult?.ecartHorlogeImportant && <p className="receiver-warning">Horloge décalée de {Math.round((sale.serverResult.ecartHorlogeMs ?? 0) / 1000)} s à la synchronisation.</p>}
          {sale.status === "REJECTED" && <button className="receiver-link" onClick={() => onRetrySale(sale)}>Réessayer la synchronisation</button>}
          <button className="receiver-link" onClick={() => onReprintSale(sale)} disabled={printerBusy || !printerConnected}>
            Réimprimer en DUPLICATA{sale.duplicateCount ? ` (${sale.duplicateCount})` : ""}
          </button>
          {/* Le panneau imprimante n'existe que sur l'écran Vente : sans ce rappel, rien n'indique ici
              pourquoi le bouton est grisé ni comment y remédier. */}
          {!printerBusy && !printerConnected && <p className="receiver-warning">Connectez l’imprimante depuis l’écran Vente pour réimprimer.</p>}
        </article>
      ))}</div> : <p className="receiver-empty">Aucune vente enregistrée pour {hasConfig ? "ce trajet" : "le moment (aucun trajet en cours)"}.</p>}
      {currentSales.length > salesAffichees.length && (
        <button className="receiver-link" onClick={() => setNombreAffiche((valeur) => valeur + LOT_INITIAL)}>
          Afficher {Math.min(LOT_INITIAL, currentSales.length - salesAffichees.length)} ventes de plus ({salesAffichees.length} / {currentSales.length})
        </button>
      )}
    </section>
  );
}
