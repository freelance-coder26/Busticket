import { useEffect, useRef, useState } from "react";
import { printerService } from "./printer/printer-service.js";

export const printerStateLabels: Record<string, string> = {
  DISCONNECTED: "Déconnectée",
  SCANNING: "Recherche en cours…",
  CONNECTING: "Connexion…",
  CONNECTED: "Connectée",
  PRINTING: "Impression…",
  ERROR: "Erreur imprimante",
};

export type PrinterTarget = { serviceUuid: string; characteristicUuid: string; writeMode: string };
export type PrinterStatus = { state: string; deviceName: string | null; target: PrinterTarget | null; message: string | null };
export type PrinterDevice = { deviceId: string; name: string };

// Isole l'état et les actions de l'imprimante Bluetooth (recherche, connexion, test) de la logique de
// vente/clôture du receveur : rien ici ne touche au store local ni aux ventes — voir printer-service.js
// pour le transport et imprimante-ticket.js pour le contenu envoyé. setNotice reste fourni par
// l'appelant car l'état "notice" est partagé avec d'autres flux (synchronisation, ouverture de trajet).
export function useReceiverPrinter(setNotice: (message: string) => void) {
  const [printerStatus, setPrinterStatus] = useState<PrinterStatus>(printerService.getState());
  const [printerDevices, setPrinterDevices] = useState<PrinterDevice[]>([]);
  const [printerTargets, setPrinterTargets] = useState<PrinterTarget[]>([]);
  const [paperWidthMm, setPaperWidthMm] = useState<58 | 80>(58);
  const [printerBusy, setPrinterBusy] = useState(false);
  const [printerError, setPrinterError] = useState("");
  const printerDetailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    return printerService.subscribe(setPrinterStatus);
  }, []);

  // Le panneau imprimante est repliable, mais une erreur doit rester visible même s'il a été replié :
  // on force son ouverture quand une nouvelle erreur apparaît, sans empêcher l'utilisateur de le replier ensuite.
  useEffect(() => {
    if ((printerError || printerStatus.message) && printerDetailsRef.current) {
      printerDetailsRef.current.open = true;
    }
  }, [printerError, printerStatus.message]);

  async function searchPrinters() {
    setPrinterBusy(true);
    setPrinterError("");
    setPrinterDevices([]);
    try {
      const devices = await printerService.scan();
      setPrinterDevices(devices);
      if (!devices.length) setNotice("Aucune imprimante BLE détectée. Vérifiez qu’elle est allumée et à proximité.");
    } catch (printerRequestError) {
      setPrinterError(printerRequestError instanceof Error ? printerRequestError.message : "Recherche Bluetooth impossible.");
    } finally {
      setPrinterBusy(false);
    }
  }

  async function connectPrinter(device: PrinterDevice) {
    setPrinterBusy(true);
    setPrinterError("");
    try {
      const targets = await printerService.connect(device);
      setPrinterTargets(targets);
      setNotice(`Imprimante connectée : ${device.name}.`);
    } catch (printerRequestError) {
      setPrinterError(printerRequestError instanceof Error ? printerRequestError.message : "Connexion à l’imprimante impossible.");
    } finally {
      setPrinterBusy(false);
    }
  }

  async function reconnectPrinter() {
    setPrinterBusy(true);
    setPrinterError("");
    try {
      const targets = await printerService.reconnect();
      setPrinterTargets(targets);
      setNotice(`Imprimante reconnectée : ${printerService.getState().deviceName}.`);
    } catch (printerRequestError) {
      setPrinterError(printerRequestError instanceof Error ? printerRequestError.message : "Reconnexion impossible.");
    } finally {
      setPrinterBusy(false);
    }
  }

  async function disconnectPrinter() {
    setPrinterBusy(true);
    setPrinterError("");
    try {
      await printerService.disconnect();
      setPrinterTargets([]);
    } catch (printerRequestError) {
      setPrinterError(printerRequestError instanceof Error ? printerRequestError.message : "Déconnexion impossible.");
    } finally {
      setPrinterBusy(false);
    }
  }

  async function testPrint() {
    setPrinterBusy(true);
    setPrinterError("");
    try {
      await printerService.testPrint(paperWidthMm);
      setNotice("Données de test envoyées. Vérifiez le ticket sur papier.");
    } catch (printerRequestError) {
      setPrinterError(printerRequestError instanceof Error ? printerRequestError.message : "Test d’impression impossible.");
    } finally {
      setPrinterBusy(false);
    }
  }

  return {
    printerStatus, printerDevices, printerTargets, paperWidthMm, setPaperWidthMm,
    printerBusy, setPrinterBusy, printerError, setPrinterError, printerDetailsRef,
    searchPrinters, connectPrinter, reconnectPrinter, disconnectPrinter, testPrint,
  };
}
