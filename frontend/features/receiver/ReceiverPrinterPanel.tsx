import type { RefObject } from "react";
import { printerService } from "./printer/printer-service.js";
import type { PrinterDevice, PrinterStatus, PrinterTarget } from "./useReceiverPrinter";

// Pastille compacte « • Imprimante » (voir maquette) : repliée, elle n'affiche que l'état ; dépliée,
// elle donne accès à la recherche/connexion Bluetooth sans occuper d'espace le reste du temps.
export default function ReceiverPrinterPanel({
  printerDetailsRef, printerStatus, printerDevices, printerTargets, paperWidthMm, setPaperWidthMm,
  printerBusy, printerError, setPrinterError, searchPrinters, connectPrinter, reconnectPrinter, disconnectPrinter, testPrint,
}: {
  printerDetailsRef: RefObject<HTMLDetailsElement | null>;
  printerStatus: PrinterStatus;
  printerDevices: PrinterDevice[];
  printerTargets: PrinterTarget[];
  paperWidthMm: 58 | 80;
  setPaperWidthMm: (value: 58 | 80) => void;
  printerBusy: boolean;
  printerError: string;
  setPrinterError: (message: string) => void;
  searchPrinters: () => void;
  connectPrinter: (device: PrinterDevice) => void;
  reconnectPrinter: () => void;
  disconnectPrinter: () => void;
  testPrint: () => void;
}) {
  // Pastille simplifiée (voir maquette) : un simple point vert/rouge, sans détailler l'état exact —
  // le detail (nom de l'appareil, messages d'erreur) reste visible une fois le panneau déplié.
  const imprimanteActive = printerStatus.state === "CONNECTED" || printerStatus.state === "PRINTING";
  return (
    <details ref={printerDetailsRef} className="receiver-card receiver-printer-card">
      <summary className="receiver-printer-heading">
        <span className={imprimanteActive ? "receiver-printer-state is-active" : "receiver-printer-state"}>
          {/* Le texte porte aussi l'état, pas seulement la couleur du point : en plein soleil ou pour
              un utilisateur daltonien, la couleur seule ne serait pas perceptible. */}
          {imprimanteActive ? "Imprimante connectée" : "Imprimante déconnectée"}
        </span>
        <svg className="receiver-printer-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <p className="muted">
        {printerStatus.deviceName
          ? `Appareil : ${printerStatus.deviceName}`
          : "Aucune imprimante connectée."}
      </p>
      {!printerService.isAvailable() ? (
        <p className="receiver-empty">Le Bluetooth est disponible dans l’application Android, pas dans le navigateur.</p>
      ) : (
        <>
          <label className="field receiver-printer-width">
            Largeur du papier (test uniquement)
            <select value={paperWidthMm} onChange={(event) => setPaperWidthMm(event.target.value === "80" ? 80 : 58)}>
              <option value={58}>58 mm</option>
              <option value={80}>80 mm</option>
            </select>
          </label>
          <div className="receiver-printer-actions">
            <button className="button button-quiet" onClick={() => void searchPrinters()} disabled={printerBusy}>
              {printerStatus.state === "SCANNING" ? "Recherche…" : "Rechercher"}
            </button>
            {printerStatus.state !== "CONNECTED" && (
              <button className="button button-quiet" onClick={() => void reconnectPrinter()} disabled={printerBusy}>
                Reconnecter
              </button>
            )}
            <button className="button button-primary" onClick={() => void testPrint()} disabled={printerBusy || printerStatus.state !== "CONNECTED"}>
              Tester l’impression
            </button>
            {printerStatus.state === "CONNECTED" && (
              <button className="button button-quiet" onClick={() => void disconnectPrinter()} disabled={printerBusy}>
                Déconnecter
              </button>
            )}
          </div>
          {printerTargets.length > 1 && (
            <label className="field receiver-printer-width">
              Canal d’écriture
              <select
                value={printerStatus.target
                  ? `${printerStatus.target.serviceUuid}/${printerStatus.target.characteristicUuid}`
                  : ""}
                title={printerStatus.target ? `${printerStatus.target.serviceUuid} / ${printerStatus.target.characteristicUuid}` : undefined}
                onChange={(event) => {
                  const target = printerTargets.find((candidate) =>
                    `${candidate.serviceUuid}/${candidate.characteristicUuid}` === event.target.value);
                  if (!target) return;
                  try {
                    printerService.selectTarget(target);
                    setPrinterError("");
                  } catch (selectionError) {
                    setPrinterError(selectionError instanceof Error ? selectionError.message : "Canal d’écriture invalide.");
                  }
                }}
              >
                {printerTargets.map((target, index) => (
                  <option key={`${target.serviceUuid}/${target.characteristicUuid}`} value={`${target.serviceUuid}/${target.characteristicUuid}`}>
                    Canal {index + 1} ({target.writeMode === "WITH_RESPONSE" ? "avec réponse" : "sans réponse"})
                  </option>
                ))}
              </select>
            </label>
          )}
          {printerDevices.length > 0 && (
            <div className="receiver-service-list">
              {printerDevices.map((device) => (
                <button
                  key={device.deviceId}
                  className="receiver-service-option"
                  onClick={() => void connectPrinter(device)}
                  disabled={printerBusy}
                >
                  <strong>{device.name}</strong>
                  <span>Connecter cette imprimante BLE</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {(printerError || printerStatus.message) && (
        <p className="receiver-printer-error" role="alert">{printerError || printerStatus.message}</p>
      )}
    </details>
  );
}
