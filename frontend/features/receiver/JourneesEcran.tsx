import { useState } from "react";
import { formatGnf } from "../../../shared/admin-utils.js";
import { dateAffichageConakry, heureAffichageConakry } from "./ticket/jour-conakry.js";
import type { EtatJournee, RapportJournalier } from "./types";

// Page « Journées » du receveur : clôture de journée (exige le serveur) ou consultation du dernier
// rapport figé déjà obtenu, possible hors ligne (voir sqlite-receiver-store.js, getLatestRapportJournalier).
export default function JourneesEcran({
  rapportAffiche, etatJournee, online, loading, onCloturerJournee, onVoirDernierRapport, onFermerRapport,
}: {
  rapportAffiche: RapportJournalier | null;
  etatJournee: EtatJournee | null;
  online: boolean;
  loading: boolean;
  onCloturerJournee: () => void;
  onVoirDernierRapport: () => void;
  onFermerRapport: () => void;
}) {
  // Une journée clôturée est figée définitivement (voir backend/src/services/journees.js) : un second
  // appui explicite évite qu'un tap accidentel (téléphone en poche, bus qui bouge) la clôture sans le vouloir.
  const [confirmationDemandee, setConfirmationDemandee] = useState(false);

  if (rapportAffiche) {
    return (
      <section className="receiver-card">
        <h2>Rapport journalier</h2>
        <p className="muted">
          {dateAffichageConakry(rapportAffiche.dateJour)} · Bus {rapportAffiche.busCodeSnapshot} · {rapportAffiche.receveurNomSnapshot}
        </p>
        {rapportAffiche.trajets.map((trajet) => (
          <article key={trajet.serviceId} className="receiver-rapport-trajet">
            <strong>{trajet.ligneNom} - {trajet.terminus ?? "—"}</strong>
            <span>{heureAffichageConakry(trajet.debutAt)} → {trajet.finAt ? heureAffichageConakry(trajet.finAt) : "—"}</span>
            <ul>
              {trajet.ticketsParPrix.map((ligne) => (
                <li key={ligne.montantGnf}>{formatGnf(ligne.montantGnf)} × {ligne.tickets} = {formatGnf(ligne.sousTotalGnf)}</li>
              ))}
            </ul>
            <span>Attendu {formatGnf(trajet.totalAttenduGnf)} · Compté {formatGnf(trajet.especesCompteesGnf)} · Écart {formatGnf(trajet.ecartGnf)}</span>
          </article>
        ))}
        <div className="receiver-metrics">
          <div><span>Tickets</span><strong>{rapportAffiche.totalTickets}</strong></div>
          <div><span>Attendu</span><strong>{formatGnf(rapportAffiche.totalAttenduGnf)}</strong></div>
          <div><span>Compté</span><strong>{formatGnf(rapportAffiche.totalEspecesCompteesGnf)}</strong></div>
          <div><span>Écart</span><strong>{formatGnf(rapportAffiche.totalEcartGnf)}</strong></div>
        </div>
        <button className="receiver-link" onClick={onFermerRapport}>Fermer</button>
      </section>
    );
  }

  return (
    <section className="receiver-card receiver-end-day">
      <h2>Clôturer la journée</h2>
      {!online ? (
        <p className="receiver-empty">Connexion nécessaire pour clôturer la journée.</p>
      ) : etatJournee?.peutCloturer ? (
        <>
          <p className="muted">
            {etatJournee.trajetsEligibles} trajet(s) clôturé(s) en attente pour le {dateAffichageConakry(etatJournee.dateJour as string)}.
          </p>
          {confirmationDemandee ? (
            <>
              <p className="receiver-empty">Cette clôture est définitive et ne peut pas être annulée ensuite. Confirmer ?</p>
              <button className="button button-primary receiver-main-action" onClick={onCloturerJournee} disabled={loading}>
                {loading ? "Clôture…" : "Confirmer la clôture de la journée"}
              </button>
              <button className="receiver-link" onClick={() => setConfirmationDemandee(false)} disabled={loading}>Annuler</button>
            </>
          ) : (
            <button className="button button-primary receiver-main-action" onClick={() => setConfirmationDemandee(true)}>
              Clôturer la journée
            </button>
          )}
        </>
      ) : (
        <p className="receiver-empty">{etatJournee?.raison ?? "Chargement…"}</p>
      )}
      <button className="receiver-link" onClick={onVoirDernierRapport}>Voir le dernier rapport</button>
    </section>
  );
}
