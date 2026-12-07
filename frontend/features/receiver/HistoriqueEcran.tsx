import { formatGnf } from "../../../shared/admin-utils.js";
import type { StoredSale } from "./types";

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
  return (
    <section className="receiver-card">
      {currentSales.length ? <div className="receiver-history">{currentSales.map((sale) => (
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
    </section>
  );
}
