import { useCallback, useEffect, useState } from "react";
import { Button, useDialogFocusTrap } from "./admin-ui";
import { listSessions, revokeSession } from "./admin.api";
import type { SessionActive } from "./types";
import { formatDate } from "../../../shared/admin-utils.js";

// Reconnaissance grossière à partir du user-agent brut (purement informatif, jamais une décision
// d'accès) : les quelques mots-clés suffisent à distinguer l'app Android des navigateurs usuels.
function libelleAppareil(agentUtilisateur: string | null): string {
  if (!agentUtilisateur) return "Appareil inconnu";
  if (/android/i.test(agentUtilisateur)) return "Application Android";
  if (/iphone|ipad/i.test(agentUtilisateur)) return "iPhone / iPad";
  if (/firefox/i.test(agentUtilisateur)) return "Navigateur Firefox";
  if (/edg\//i.test(agentUtilisateur)) return "Navigateur Edge";
  if (/chrome/i.test(agentUtilisateur)) return "Navigateur Chrome";
  if (/safari/i.test(agentUtilisateur)) return "Navigateur Safari";
  return "Navigateur";
}

// Connexions actives de l'utilisateur courant (GET/DELETE /auth/sessions) : accessible depuis le
// profil (voir AdminApp.tsx), peu importe la page affichée, donc autonome plutôt que rattaché au
// contexte admin (AdminProvider) qui n'entoure que AdminFeaturePages.
export function SessionsDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useDialogFocusTrap<HTMLElement>(onClose);
  const [sessions, setSessions] = useState<SessionActive[] | null>(null);
  const [error, setError] = useState("");
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const charger = useCallback(() => {
    listSessions()
      .then(setSessions)
      .catch((chargeError: unknown) => {
        setError(chargeError instanceof Error ? chargeError.message : "Impossible de charger les sessions.");
      });
  }, []);

  useEffect(() => { charger(); }, [charger]);

  async function revoquer(id: string) {
    setRevokingId(id);
    setError("");
    try {
      await revokeSession(id);
      charger();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "La révocation a échoué.");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="detail-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} className="detail-dialog" role="dialog" aria-modal="true" aria-labelledby="sessions-dialog-title">
        <div className="panel-title">
          <h2 id="sessions-dialog-title">Sessions actives</h2>
          <button className="alert-close" onClick={onClose} aria-label="Fermer">×</button>
        </div>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {!sessions ? (
          <p className="muted">Chargement…</p>
        ) : sessions.length === 0 ? (
          <p className="muted">Aucune session active.</p>
        ) : (
          <ul className="sessions-list">
            {sessions.map((item) => (
              <li key={item.id} className="sessions-list-item">
                <div>
                  <strong>{libelleAppareil(item.agentUtilisateur)}{item.estSessionActuelle ? " — cette session" : ""}</strong>
                  <small className="table-sub">{item.adresseIp ?? "IP inconnue"} · dernière activité {formatDate(item.createdAt)}</small>
                </div>
                {/* La session courante se ferme via le bouton « Se déconnecter » habituel (profil,
                    AdminApp.tsx), qui vide aussi correctement l'état client ; la dupliquer ici
                    reviendrait à proposer deux déconnexions incohérentes pour le même appareil. */}
                {!item.estSessionActuelle && (
                  <Button
                    variant="danger"
                    type="button"
                    disabled={revokingId === item.id}
                    onClick={() => void revoquer(item.id)}
                  >
                    {revokingId === item.id ? "…" : "Déconnecter"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
