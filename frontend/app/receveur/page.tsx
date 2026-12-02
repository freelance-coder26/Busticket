"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Network } from "@capacitor/network";
import { buildPriceButtons, calculateFareByTroncons } from "../../../shared/fare.js";
import { formatGnf } from "../../../shared/admin-utils.js";
import { apiRequest, clearSession, getSession } from "../../services/api.js";
import { getReceiverStore } from "../../features/receiver/sqlite-receiver-store.js";
import { printerService } from "../../features/receiver/printer/printer-service.js";
import { construireTicket } from "../../features/receiver/ticket/construireTicket.js";
import { dateAffichageConakry, heureAffichageConakry } from "../../features/receiver/ticket/jour-conakry.js";
import TicketPreview from "../../features/receiver/ticket/TicketPreview";
import ReceiverShell, { type ReceiverPage } from "../../features/receiver/ReceiverShell";

type Stop = { id: string; nom: string; position: number };
type Terminus = { sens: "ALLER" | "RETOUR"; nom: string };
type LigneDisponible = { id: string; nom: string; actif: boolean; reperes: Stop[]; termini: Terminus[] };
type ReceiverSession = {
  utilisateur: { id: string; nom: string; login: string; role: string; transporteurId: string | null };
  accessToken: string;
};
type Configuration = {
  service: {
    id: string;
    statut: "OUVERT" | "TERMINE" | "CLOTURE";
    sens: "ALLER" | "RETOUR";
    debutAt: string;
    bus: { id: string; code: string; nom: string };
    // terminus est dérivé côté serveur des repères + du sens (voir backend/src/routes/services.js) :
    // aucune nouvelle colonne, les repères eux-mêmes ne servent plus qu'à l'affichage du terminus
    // et à un usage GPS/admin futur (voir livraison, « devenu inutilisé »).
    ligne: { nom: string; reperes: Stop[]; terminus: string | null };
    receveur: { id: string; nom: string; login: string };
    transporteur?: { nom: string };
    appareil: { id: string; prefixeTicket: string } | null;
  };
  tarif: { montantGnf: number };
  // Nombre de boutons de prix (1 à N tronçons) : un paramètre serveur, jamais codé en dur ici.
  maxTroncons: number;
};
type DonneesVente = {
  clientVenteId: string;
  numeroTicket: string;
  serviceId: string;
  appareilId: string;
  busCode: string;
  troncons: number;
  prixUnitaireGnf: number;
  montantGnf: number;
  vendueAtClient: string;
  duplicataCount: number;
};
type StoredSale = {
  data: DonneesVente;
  status: "PENDING" | "SYNCED" | "REJECTED";
  message: string | null;
  serverResult?: { ecartHorlogeImportant?: boolean; ecartHorlogeMs?: number } | null;
  duplicateCount?: number;
};
type NewSaleInput = {
  clientVenteId: string;
  serviceId: string;
  appareilId: string;
  busCode: string;
  troncons: number;
  prixUnitaireGnf: number;
  montantGnf: number;
  vendueAtClient: string;
};
type ReceiverStore = {
  listConfigurations(): Promise<Configuration[]>;
  getConfiguration(serviceId: string): Promise<Configuration | null>;
  saveConfiguration(configuration: Configuration): Promise<void>;
  getSales(serviceId?: string): Promise<StoredSale[]>;
  getPendingSales(): Promise<unknown[]>;
  countUnsyncedSales(serviceId: string): Promise<number>;
  createSale(input: NewSaleInput): Promise<StoredSale>;
  retrySale(clientVenteId: string): Promise<void>;
  recordDuplicatePrint(clientVenteId: string): Promise<number>;
  peekNextTicketNumber(busCode: string, vendueAtClient: string): Promise<{ jour: string; compteur: string; numeroTicket: string }>;
  saveRapportJournalier(rapport: RapportJournalier): Promise<void>;
  getLatestRapportJournalier(): Promise<RapportJournalier | null>;
};
// Une ligne du compte de clôture : « 2 000 x 12 = 24 000 », voir backend/src/services/services.js
// (ticketsParPrixDuService), toujours recalculée à partir des tickets enregistrés, jamais saisie.
type TicketsParPrixLigne = { montantGnf: number; tickets: number; sousTotalGnf: number };
// Ce que l'écran de compte affiche avant confirmation (GET /services/:id/compte-cloture) : lecture
// seule, rejouable sans effet de bord tant que la clôture n'est pas confirmée.
type CompteCloture = { ticketsParPrix: TicketsParPrixLigne[]; totalAttenduGnf: number };
// Détail figé d'un trajet dans le rapport journalier (voir RapportJournalier.trajets côté backend).
type TrajetRapport = {
  serviceId: string;
  ligneNom: string;
  terminus: string | null;
  sens: "ALLER" | "RETOUR";
  debutAt: string;
  finAt: string | null;
  ticketsParPrix: TicketsParPrixLigne[];
  totalAttenduGnf: number;
  especesCompteesGnf: number;
  ecartGnf: number;
};
// Instantané figé d'une journée (voir backend/prisma/schema.prisma, modèle RapportJournalier) : une
// fois reçu, plus jamais recalculé côté client, même affiché à nouveau depuis le cache hors ligne.
type RapportJournalier = {
  id: string;
  dateJour: string;
  receveurNomSnapshot: string;
  busCodeSnapshot: string;
  nombreTrajets: number;
  totalTickets: number;
  totalAttenduGnf: number;
  totalEspecesCompteesGnf: number;
  totalEcartGnf: number;
  ticketsParPrix: TicketsParPrixLigne[];
  trajets: TrajetRapport[];
};
// Réponse de GET /journees/etat : ce que l'écran « Clôturer la journée » affiche pour activer ou non
// son bouton (voir backend/src/services/journees.js, etatJournee).
type EtatJournee = { peutCloturer: boolean; code: string | null; raison: string | null; dateJour: string | null; trajetsEligibles: number };
// Ce que l'écran de vente prépare après un appui sur un bouton de prix, avant toute validation :
// rien n'est encore enregistré ni consommé (voir cahier des charges, section APERÇU DU TICKET). Le
// numéro affiché est un numéro provisoire (peekNextTicketNumber, lecture seule) : il n'est fixé
// pour de vrai que dans la transaction atomique de createSale, à la validation.
type VenteEnPreparation = {
  troncons: number;
  montantGnf: number;
  vendueAtClient: string;
  numeroTicketProvisoire: string;
  jour: string;
  compteur: string;
};

// Le numéro de ticket est {codeBus}-{AAAAMMJJ}-{compteur sur 4 chiffres}. Le compteur est toujours
// exactement 4 chiffres en fin de chaîne et le jour les 8 chiffres juste avant : on les retrouve
// ainsi même si le code bus contient lui-même des tirets, plutôt que de découper sur les tirets.
function extraireJourEtCompteur(numeroTicket: string) {
  return { jour: numeroTicket.slice(0, -5).slice(-8), compteur: numeroTicket.slice(-4) };
}

const newUuid = () => globalThis.crypto.randomUUID();
const printerStateLabels: Record<string, string> = {
  DISCONNECTED: "Déconnectée",
  SCANNING: "Recherche en cours…",
  CONNECTING: "Connexion…",
  CONNECTED: "Connectée",
  PRINTING: "Impression…",
  ERROR: "Erreur imprimante",
};

// Source unique des champs du ticket (construireTicket.js produit le contenu, celui-ci ne fait que
// rassembler les données depuis la configuration locale et une vente, qu'elle soit déjà enregistrée
// (impression/réimpression) ou encore provisoire (aperçu, voir peekNextTicketNumber).
function donneesTicket(
  configuration: Configuration,
  valeurs: { numeroTicket: string; jour: string; compteur: string; troncons: number; montantGnf: number; vendueAtClient: string; duplicataCount?: number },
  { duplicata = false }: { duplicata?: boolean } = {},
) {
  const { service, tarif } = configuration;
  if (!service.transporteur?.nom) {
    throw new Error("Téléchargez à nouveau la configuration du trajet pour inclure le nom du transporteur sur le ticket.");
  }
  return {
    transporteurNom: service.transporteur.nom,
    busCode: service.bus.code,
    numeroTicket: valeurs.numeroTicket,
    jour: valeurs.jour,
    compteur: valeurs.compteur,
    ligneNom: service.ligne.nom,
    terminus: service.ligne.terminus ?? "",
    troncons: valeurs.troncons,
    tarifUnitaireGnf: tarif.montantGnf,
    montantGnf: valeurs.montantGnf,
    dateAffichage: dateAffichageConakry(valeurs.vendueAtClient),
    heureAffichage: heureAffichageConakry(valeurs.vendueAtClient),
    receveurCode: service.receveur.login,
    duplicata,
    duplicataCount: valeurs.duplicataCount ?? 0,
  };
}

export default function ReceiverPage() {
  const router = useRouter();
  // Hors app Android (navigateur ordinaire), getReceiverStore() retombe sur MemoryReceiverStore : rien
  // n'est persisté, tout est perdu au moindre rechargement. Ça reste utile en développement, mais le
  // receveur doit le savoir avant de vendre des tickets dans ce contexte.
  const isNativeApp = Capacitor.isNativePlatform();
  const [session, setCurrentSession] = useState<ReceiverSession | null>(null);
  const [store, setStore] = useState<ReceiverStore | null>(null);
  const [config, setConfig] = useState<Configuration | null>(null);
  const [lignes, setLignes] = useState<LigneDisponible[]>([]);
  const [ligneChoisieId, setLigneChoisieId] = useState("");
  const [sales, setSales] = useState<StoredSale[]>([]);
  // Page active dans la sidebar du shell (voir ReceiverShell.tsx). "vente" est la page par défaut.
  const [page, setPage] = useState<ReceiverPage>("vente");
  // À l'intérieur de la page « Vente » : "ticket" (aperçu) et "compte-cloture" la remplacent
  // temporairement, plein écran, avant de revenir à "vente".
  const [screen, setScreen] = useState<"vente" | "ticket" | "compte-cloture">("vente");
  // Nombre total de ventes en attente de synchronisation, tous trajets confondus (y compris ceux déjà
  // clôturés) : c'est ce que montre le badge global du shell, pas seulement le trajet en cours.
  const [pendingCount, setPendingCount] = useState(0);
  const [venteEnPreparation, setVenteEnPreparation] = useState<VenteEnPreparation | null>(null);
  const [ticketImprime, setTicketImprime] = useState<StoredSale | null>(null);
  const [compteCloture, setCompteCloture] = useState<CompteCloture | null>(null);
  const [especesComptees, setEspecesComptees] = useState("");
  const [etatJournee, setEtatJournee] = useState<EtatJournee | null>(null);
  const [rapportAffiche, setRapportAffiche] = useState<RapportJournalier | null>(null);
  const [online, setOnline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [printerStatus, setPrinterStatus] = useState<{
    state: string;
    deviceName: string | null;
    target: { serviceUuid: string; characteristicUuid: string; writeMode: string } | null;
    message: string | null;
  }>(printerService.getState());
  const [printerDevices, setPrinterDevices] = useState<Array<{ deviceId: string; name: string }>>([]);
  const [printerTargets, setPrinterTargets] = useState<Array<{
    serviceUuid: string;
    characteristicUuid: string;
    writeMode: string;
  }>>([]);
  const [paperWidthMm, setPaperWidthMm] = useState<58 | 80>(58);
  const [printerBusy, setPrinterBusy] = useState(false);
  const [printerError, setPrinterError] = useState("");
  const syncRef = useRef<() => void>(() => {});
  const printerDetailsRef = useRef<HTMLDetailsElement>(null);
  // Protection supplémentaire contre un double appui sur « Valider » : au-delà du bouton désactivé
  // pendant l'enregistrement, cette référence empêche un second appel de createSale de partir avant
  // que l'état React n'ait eu le temps de se mettre à jour.
  const validationEnCoursRef = useRef(false);
  // Même protection contre un double appui que validationEnCoursRef, mais pour la clôture du trajet
  // et celle de la journée (deux actions serveur qui ne doivent jamais partir deux fois).
  const clotureEnCoursRef = useRef(false);
  const journeeEnCoursRef = useRef(false);

  const ligneChoisie = useMemo(() => lignes.find((ligne) => ligne.id === ligneChoisieId) ?? null, [lignes, ligneChoisieId]);
  const boutonsDePrix = useMemo(() => {
    if (!config) return [];
    return buildPriceButtons({ unitFareGnf: config.tarif.montantGnf, maxTroncons: config.maxTroncons });
  }, [config]);
  // Écart affiché en direct sur l'écran de compte (espèces comptées - total attendu) : null tant que
  // la saisie n'est pas un entier exploitable, pour ne jamais tenter de formater une valeur invalide.
  const ecartCloture = useMemo(() => {
    if (!compteCloture || especesComptees.trim() === "") return null;
    const especes = Number(especesComptees);
    if (!Number.isInteger(especes)) return null;
    return especes - compteCloture.totalAttenduGnf;
  }, [compteCloture, especesComptees]);

  async function reloadSales(serviceId?: string, receiverStore: ReceiverStore | null = store) {
    if (!receiverStore) return;
    setSales(await receiverStore.getSales(serviceId));
    setPendingCount((await receiverStore.getPendingSales()).length);
  }

  async function syncNow() {
    if (!store || !getSession()) return;
    setSyncing(true);
    try {
      const { syncPendingSales } = await import("../../features/receiver/receiver-sync.js");
      const result = await syncPendingSales(store, (ventes: unknown[]) =>
        apiRequest<{ ventes: Array<{ clientVenteId: string; statut: string; raison?: string }> }>(
          "/sync/ventes",
          { method: "POST", body: { ventes } },
        ));
      await reloadSales(config?.service.id);
      setNotice(result.accepted
        ? `${result.accepted} vente(s) confirmée(s) par le serveur.`
        : result.refused
          ? `${result.refused} vente(s) refusée(s) — consultez l’historique.`
          : result.remaining
            ? `${result.remaining} vente(s) attendent la synchronisation.`
            : "");
      setError("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Synchronisation impossible.");
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    syncRef.current = () => { void syncNow(); };
  });

  useEffect(() => {
    return printerService.subscribe(setPrinterStatus);
  }, []);

  // La clôture de journée exige le serveur : on rafraîchit son état chaque fois que la page
  // « Journées » redevient visible et que la connexion revient (l'état indique lui-même si un trajet
  // encore ouvert empêche la clôture, voir backend/src/services/journees.js, etatJournee).
  useEffect(() => {
    if (page === "journees" && online) void chargerEtatJournee();
  }, [page, online]);

  // Le panneau imprimante est repliable, mais une erreur doit rester visible même s'il a été replié :
  // on force son ouverture quand une nouvelle erreur apparaît, sans empêcher l'utilisateur de le replier ensuite.
  useEffect(() => {
    if ((printerError || printerStatus.message) && printerDetailsRef.current) {
      printerDetailsRef.current.open = true;
    }
  }, [printerError, printerStatus.message]);

  async function chargerLignes() {
    try {
      const response = await apiRequest<{ lignes: LigneDisponible[] }>("/lignes");
      setLignes(response.lignes.filter((ligne) => ligne.actif && ligne.termini.length === 2));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Chargement des lignes impossible.");
    }
  }

  // Au démarrage : reprendre le trajet ouvert s'il en existe un (en local d'abord — l'app doit
  // fonctionner hors ligne — sinon côté serveur pour un appareil neuf), sinon proposer d'en ouvrir un.
  async function chercherTrajetOuvert(receiverStore: ReceiverStore) {
    const cachedConfigs = await receiverStore.listConfigurations();
    const configActive = cachedConfigs.find((item) => item.service.statut === "OUVERT");
    if (configActive) {
      setConfig(configActive);
      await reloadSales(configActive.service.id, receiverStore);
      return;
    }
    try {
      const response = await apiRequest<{ services: Array<{ id: string; statut: string }> }>("/services");
      const ouvert = response.services.find((service) => service.statut === "OUVERT");
      if (ouvert) {
        const configuration = await apiRequest<Configuration>(`/config-service?serviceId=${encodeURIComponent(ouvert.id)}`);
        await receiverStore.saveConfiguration(configuration);
        setConfig(configuration);
        await reloadSales(configuration.service.id, receiverStore);
        return;
      }
    } catch {
      // Hors ligne au démarrage et aucun trajet en cache : l'écran d'ouverture s'affichera, et le
      // receveur pourra réessayer une fois en ligne (ouvrir un trajet exige le serveur).
    }
    await chargerLignes();
  }

  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const receiverStore = await getReceiverStore();
        if (!active) return;
        setStore(receiverStore);

        const savedSession = getSession() as ReceiverSession | null;
        if (savedSession?.utilisateur.role === "RECEVEUR") {
          setCurrentSession(savedSession);
          await chercherTrajetOuvert(receiverStore);
          const status = await Network.getStatus();
          setOnline(status.connected);
          if (status.connected) syncRef.current();
        } else {
          // La connexion se fait désormais sur la page partagée (voir app/page.tsx).
          router.push("/");
          return;
        }
      } catch (initializationError) {
        setError(initializationError instanceof Error
          ? initializationError.message
          : "Impossible d’initialiser le stockage local.");
      }
    }

    void initialize();
    let networkListener: { remove: () => void } | undefined;
    void Network.addListener("networkStatusChange", (status) => {
      setOnline(status.connected);
      if (status.connected) syncRef.current();
    }).then((listener) => {
      networkListener = listener;
    }).catch((networkError: unknown) => {
      setError(networkError instanceof Error ? networkError.message : "État du réseau indisponible.");
    });

    const onOnline = () => {
      setOnline(true);
      syncRef.current();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      void networkListener?.remove();
    };
  }, [router]);

  async function ouvrirTrajet(ligneId: string, sens: "ALLER" | "RETOUR") {
    if (!store) {
      setError("Le stockage local n’est pas encore prêt.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { service } = await apiRequest<{ service: { id: string } }>("/services", {
        method: "POST",
        body: { ligneId, sens },
      });
      const configuration = await apiRequest<Configuration>(`/config-service?serviceId=${encodeURIComponent(service.id)}`);
      await store.saveConfiguration(configuration);
      setConfig(configuration);
      await reloadSales(configuration.service.id, store);
      setScreen("vente");
      // Le trajet est bien ouvert même sans appareil attribué : la vente sera simplement désactivée
      // sur le tableau de bord jusqu'à ce que le transporteur associe un appareil à ce receveur.
      setNotice(configuration.service.appareil
        ? "Trajet ouvert."
        : "Trajet ouvert, mais aucun appareil n’est attribué à ce receveur : la vente reste désactivée jusqu’à ce que le transporteur l’associe.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Impossible d’ouvrir le trajet.");
    } finally {
      setLoading(false);
    }
  }

  // Écran de compte (lecture seule, voir GET /services/:id/compte-cloture) : rejouable sans effet de
  // bord, donc sans protection anti-double-appui particulière au-delà du disabled={loading} habituel.
  async function ouvrirCompteCloture() {
    if (!config) return;
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest<{ ticketsParPrix: TicketsParPrixLigne[]; totalAttenduGnf: number }>(
        `/services/${config.service.id}/compte-cloture`,
      );
      setCompteCloture({ ticketsParPrix: result.ticketsParPrix, totalAttenduGnf: result.totalAttenduGnf });
      setEspecesComptees("");
      setScreen("compte-cloture");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Impossible de préparer le compte de clôture (connexion nécessaire).");
    } finally {
      setLoading(false);
    }
  }

  // Confirmation de la clôture du trajet : une seule transaction côté serveur (voir
  // backend/src/services/services.js, closeService). Un trajet clôturé ne reçoit plus aucune vente et
  // n'est pas réouvrable par le receveur.
  async function confirmerClotureTrajet() {
    if (!config || !compteCloture || clotureEnCoursRef.current) return;
    const especes = Number(especesComptees);
    if (!Number.isInteger(especes) || especes < 0) {
      setError("Saisissez un montant d’espèces comptées valide (0 ou plus).");
      return;
    }
    clotureEnCoursRef.current = true;
    setLoading(true);
    setError("");
    try {
      try {
        await apiRequest(`/services/${config.service.id}/cloture`, {
          method: "POST",
          body: { especesCompteesGnf: especes },
        });
      } catch (requestError) {
        // Double appui, ou reprise après une coupure réseau survenue juste après une clôture déjà
        // réussie côté serveur : le trajet est bel et bien clôturé, on continue comme un succès.
        const code = requestError instanceof Error ? (requestError as Error & { code?: string }).code : undefined;
        if (code !== "TRAJET_DEJA_CLOTURE") throw requestError;
      }
      setCompteCloture(null);
      setEspecesComptees("");
      setConfig(null);
      setTicketImprime(null);
      setScreen("vente");
      setNotice("Trajet clôturé. Ouvrez un nouveau trajet ou clôturez la journée.");
      await chargerLignes();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Impossible de clôturer le trajet.");
    } finally {
      clotureEnCoursRef.current = false;
      setLoading(false);
    }
  }

  // L'état de clôture de journée exige le serveur (comme l'ouverture d'un trajet) : seule la
  // consultation d'un rapport déjà généré reste possible hors ligne (voir getLatestRapportJournalier).
  async function chargerEtatJournee() {
    try {
      setEtatJournee(await apiRequest<EtatJournee>("/journees/etat"));
    } catch {
      setEtatJournee(null);
    }
  }

  async function clotureJournee() {
    if (journeeEnCoursRef.current) return;
    journeeEnCoursRef.current = true;
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest<{ rapport: RapportJournalier }>("/journees/cloture", { method: "POST", body: {} });
      if (store) await store.saveRapportJournalier(result.rapport);
      setRapportAffiche(result.rapport);
      setEtatJournee(null);
      setNotice("Journée clôturée.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Impossible de clôturer la journée.");
      await chargerEtatJournee();
    } finally {
      journeeEnCoursRef.current = false;
      setLoading(false);
    }
  }

  // Permet de revoir le dernier rapport depuis le cache local, y compris hors ligne.
  async function voirDernierRapport() {
    if (!store) return;
    const cached = await store.getLatestRapportJournalier();
    if (cached) {
      setRapportAffiche(cached);
    } else {
      setError("Aucun rapport journalier disponible pour le moment.");
    }
  }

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

  async function connectPrinter(device: { deviceId: string; name: string }) {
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

  async function reprintSale(sale: StoredSale) {
    if (!store || !config) return;
    setPrinterBusy(true);
    setPrinterError("");
    try {
      const duplicateCount = await store.recordDuplicatePrint(sale.data.clientVenteId);
      const ticket = construireTicket(donneesTicket(config, {
        numeroTicket: sale.data.numeroTicket,
        ...extraireJourEtCompteur(sale.data.numeroTicket),
        troncons: sale.data.troncons,
        montantGnf: sale.data.montantGnf,
        vendueAtClient: sale.data.vendueAtClient,
        duplicataCount: duplicateCount,
      }, { duplicata: true }));
      await printerService.printTicket(ticket, {});
      await reloadSales(config.service.id);
      setNotice(`Ticket ${sale.data.numeroTicket} réimprimé en DUPLICATA (${duplicateCount}).`);
      // La réimpression peut avoir repassé une vente déjà synchronisée en attente (pour reporter
      // le nouveau compteur au serveur) : on relance la synchronisation si possible.
      if (online) void syncNow();
    } catch (printerRequestError) {
      setPrinterError(printerRequestError instanceof Error ? printerRequestError.message : "Réimpression impossible.");
    } finally {
      setPrinterBusy(false);
    }
  }

  async function choisirPrix(troncons: number) {
    if (!config || !store) return;
    const fare = calculateFareByTroncons({ troncons, unitFareGnf: config.tarif.montantGnf, maxTroncons: config.maxTroncons });
    // L'heure est figée ici (et réutilisée à la validation) pour que l'aperçu et le papier imprimé
    // affichent exactement la même date/heure. Le numéro est seulement « regardé » (peek) : rien
    // n'est consommé avant la validation, conformément au cahier des charges.
    const vendueAtClient = new Date().toISOString();
    const apercu = await store.peekNextTicketNumber(config.service.bus.code, vendueAtClient);
    setVenteEnPreparation({
      troncons, montantGnf: fare.amountGnf, vendueAtClient,
      numeroTicketProvisoire: apercu.numeroTicket, jour: apercu.jour, compteur: apercu.compteur,
    });
    setScreen("ticket");
  }

  async function validerEtImprimer() {
    if (!store || !config || !venteEnPreparation || !config.service.appareil || validationEnCoursRef.current) return;
    validationEnCoursRef.current = true;
    setLoading(true);
    setPrinterError("");
    try {
      const sale = await store.createSale({
        clientVenteId: newUuid(),
        serviceId: config.service.id,
        appareilId: config.service.appareil.id,
        busCode: config.service.bus.code,
        troncons: venteEnPreparation.troncons,
        prixUnitaireGnf: config.tarif.montantGnf,
        montantGnf: venteEnPreparation.montantGnf,
        vendueAtClient: venteEnPreparation.vendueAtClient,
      });
      await reloadSales(config.service.id);
      setVenteEnPreparation(null);
      setTicketImprime(sale);
      // On revient toujours à l'écran de vente après la tentative d'impression (succès ou non) : en
      // cas d'échec, la carte « Dernier ticket » y propose « Réimprimer » (voir plus bas).
      setScreen("vente");
      if (online) void syncNow();

      try {
        const ticket = construireTicket(donneesTicket(config, {
          numeroTicket: sale.data.numeroTicket,
          ...extraireJourEtCompteur(sale.data.numeroTicket),
          troncons: sale.data.troncons,
          montantGnf: sale.data.montantGnf,
          vendueAtClient: sale.data.vendueAtClient,
        }));
        await printerService.printTicket(ticket, {});
        setNotice(`Ticket ${sale.data.numeroTicket} imprimé.`);
      } catch (printerRequestError) {
        const detail = printerRequestError instanceof Error ? ` ${printerRequestError.message}` : "";
        setPrinterError(`Impression non confirmée.${detail} La vente reste enregistrée et réimprimable depuis l’historique.`);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Impossible d’enregistrer la vente localement.");
    } finally {
      validationEnCoursRef.current = false;
      setLoading(false);
    }
  }

  async function signOut() {
    try {
      const current = getSession() as ReceiverSession | null;
      if (current) await apiRequest("/auth/logout", { method: "POST" });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Déconnexion serveur impossible.");
    } finally {
      clearSession();
      setCurrentSession(null);
      setConfig(null);
      setSales([]);
      router.push("/");
    }
  }

  const currentSales = useMemo(
    () => (config ? sales.filter((sale) => sale.data.serviceId === config.service.id) : []),
    [sales, config],
  );
  const dayRevenue = useMemo(() => currentSales
    .filter((sale) => sale.status !== "REJECTED")
    .reduce((sum, sale) => sum + sale.data.montantGnf, 0), [currentSales]);
  // ticketImprime est un instantané figé au moment de la validation (statut "PENDING" à cette date) :
  // si la synchronisation refuse ensuite cette vente, ce statut figé ne le reflète jamais. On relit
  // donc son statut réel dans `sales`, tenu à jour par chaque reloadSales (y compris après syncNow).
  const ticketImprimeActuel = useMemo(() => {
    if (!ticketImprime) return null;
    return sales.find((sale) => sale.data.clientVenteId === ticketImprime.data.clientVenteId) ?? ticketImprime;
  }, [sales, ticketImprime]);

  if (!session) return <main className="loading-screen">Chargement…</main>;

  // Pastille compacte « • Imprimante » (voir maquette) : repliée, elle n'affiche que l'état ; dépliée,
  // elle donne accès à la recherche/connexion Bluetooth sans occuper d'espace le reste du temps.
  const printerPanel = (
    <details ref={printerDetailsRef} className="receiver-card receiver-printer-card">
      <summary className="receiver-printer-heading">
        <span className={`receiver-printer-state state-${printerStatus.state.toLowerCase()}`}>
          Imprimante · {printerStateLabels[printerStatus.state] ?? printerStatus.state}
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

  return (
    <ReceiverShell
      page={page}
      onNavigate={(nextPage) => {
        setPage(nextPage);
        // En quittant la page Vente par la sidebar, on abandonne un aperçu ou un compte de clôture en
        // cours (rien n'était encore enregistré) pour ne pas retomber dessus au retour sur la page.
        if (nextPage !== "vente") { setScreen("vente"); setVenteEnPreparation(null); setCompteCloture(null); }
        if (nextPage === "historique" && config) void reloadSales(config.service.id);
      }}
      busCode={config?.service.bus.code}
      receveurLogin={session.utilisateur.login}
      online={online}
      syncing={syncing}
      unsyncedCount={pendingCount}
      onSync={() => void syncNow()}
      onSignOut={() => void signOut()}
    >
      {!isNativeApp && (
        <div className="receiver-alert" role="alert">
          Mode navigateur : rien n’est enregistré de façon durable ici (ventes perdues au rechargement).
          Utilisez l’application Android pour vendre de vrais tickets.
        </div>
      )}
      {(error || notice) && (
        <div className="receiver-banner-stack">
          {error && <div className="receiver-alert" role="alert">{error}<button onClick={() => setError("")} aria-label="Fermer">×</button></div>}
          {notice && <div className="receiver-notice" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Fermer">×</button></div>}
        </div>
      )}

      {page === "journees" ? (
        rapportAffiche ? (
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
            <button className="receiver-link" onClick={() => setRapportAffiche(null)}>Fermer</button>
          </section>
        ) : (
          <section className="receiver-card receiver-end-day">
            <h2>Clôturer la journée</h2>
            {!online ? (
              <p className="receiver-empty">Connexion nécessaire pour clôturer la journée.</p>
            ) : etatJournee?.peutCloturer ? (
              <>
                <p className="muted">
                  {etatJournee.trajetsEligibles} trajet(s) clôturé(s) en attente pour le {dateAffichageConakry(etatJournee.dateJour as string)}.
                </p>
                <button className="button button-primary receiver-main-action" onClick={() => void clotureJournee()} disabled={loading}>
                  {loading ? "Clôture…" : "Clôturer la journée"}
                </button>
              </>
            ) : (
              <p className="receiver-empty">{etatJournee?.raison ?? "Chargement…"}</p>
            )}
            <button className="receiver-link" onClick={() => void voirDernierRapport()}>Voir le dernier rapport</button>
          </section>
        )
      ) : page === "historique" ? (
        <section className="receiver-card">
          {currentSales.length ? <div className="receiver-history">{currentSales.map((sale) => (
            <article key={sale.data.clientVenteId}>
              <div><strong>{sale.data.numeroTicket}</strong><span>{new Date(sale.data.vendueAtClient).toLocaleString("fr-FR")}</span></div>
              <div><strong>{formatGnf(sale.data.montantGnf)}</strong><span>{sale.data.troncons} tronçon(s)</span><span>{sale.status === "SYNCED" ? "Synchronisée" : sale.status === "REJECTED" ? `Refusée : ${sale.message}` : "En attente"}</span></div>
              {sale.serverResult?.ecartHorlogeImportant && <p className="receiver-warning">Horloge décalée de {Math.round((sale.serverResult.ecartHorlogeMs ?? 0) / 1000)} s à la synchronisation.</p>}
              {sale.status === "REJECTED" && <button className="receiver-link" onClick={async () => { if (!store || !config) return; await store.retrySale(sale.data.clientVenteId); await reloadSales(config.service.id); }}>Réessayer la synchronisation</button>}
              <button className="receiver-link" onClick={() => void reprintSale(sale)} disabled={printerBusy || printerStatus.state !== "CONNECTED"}>
                Réimprimer en DUPLICATA{sale.duplicateCount ? ` (${sale.duplicateCount})` : ""}
              </button>
            </article>
          ))}</div> : <p className="receiver-empty">Aucune vente enregistrée pour {config ? "ce trajet" : "le moment (aucun trajet en cours)"}.</p>}
        </section>
      ) : !config ? (
        <section className="receiver-card receiver-open-trajet">
          <h1>Ouvrir un trajet</h1>
          <p className="muted">Choisissez la ligne, puis le terminus vers lequel vous roulez.</p>
          <label className="field">
            Ligne
            <select value={ligneChoisieId} onChange={(event) => setLigneChoisieId(event.target.value)}>
              <option value="">Choisir une ligne</option>
              {lignes.map((ligne) => <option key={ligne.id} value={ligne.id}>{ligne.nom}</option>)}
            </select>
          </label>
          {ligneChoisie && (
            <div className="receiver-terminus-grid">
              {ligneChoisie.termini.map((terminus) => (
                <button
                  key={terminus.sens}
                  className="receiver-service-option"
                  onClick={() => void ouvrirTrajet(ligneChoisie.id, terminus.sens)}
                  disabled={loading}
                >
                  <strong>{ligneChoisie.nom} - {terminus.nom}</strong>
                  <span>{terminus.sens === "ALLER" ? "Aller" : "Retour"}</span>
                </button>
              ))}
            </div>
          )}
          {!lignes.length && <p className="receiver-empty">Aucune ligne disponible, ou connexion nécessaire. <button className="receiver-link" onClick={() => void chargerLignes()}>Réessayer</button></p>}
        </section>
      ) : (
        <>
          {screen === "vente" && (
            <>
              <section className="receiver-trip-card">
                <div className="receiver-trip-top">
                  <span className="receiver-trip-eyebrow">TRAJET EN COURS</span>
                  <span className="receiver-trip-time">Début {new Date(config.service.debutAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                </div>
                <h1>{config.service.ligne.nom} - {config.service.ligne.terminus ?? "—"}</h1>
                <div className="receiver-trip-pills">
                  <span className="pill pill-blue">{currentSales.length} ticket{currentSales.length > 1 ? "s" : ""}</span>
                  <span className="pill pill-green">{formatGnf(dayRevenue)}</span>
                </div>
              </section>

              <div className="receiver-vente-heading">
                <div><span className="receiver-vente-title">Vente</span> <span className="muted">· touchez le prix</span></div>
                {printerPanel}
              </div>
              {!config.service.appareil && (
                <p className="receiver-warning">Aucun appareil n’est attribué à ce receveur : la vente est désactivée. Contactez votre transporteur.</p>
              )}
              <div className="receiver-price-grid">
                {boutonsDePrix.map((bouton) => (
                  <button
                    key={bouton.segments}
                    className="receiver-price-button"
                    onClick={() => void choisirPrix(bouton.segments)}
                    disabled={!config.service.appareil}
                  >
                    <strong>{formatGnf(bouton.amountGnf)}</strong>
                    <span>GNF · {bouton.segments} tronçon{bouton.segments > 1 ? "s" : ""}</span>
                  </button>
                ))}
              </div>

              {ticketImprime && (printerError || ticketImprimeActuel?.status === "REJECTED") && (
                <section className="receiver-card">
                  <h2>Dernier ticket</h2>
                  <TicketPreview donnees={donneesTicket(config, {
                    numeroTicket: ticketImprime.data.numeroTicket,
                    ...extraireJourEtCompteur(ticketImprime.data.numeroTicket),
                    troncons: ticketImprime.data.troncons,
                    montantGnf: ticketImprime.data.montantGnf,
                    vendueAtClient: ticketImprime.data.vendueAtClient,
                  })} />
                  {ticketImprimeActuel?.status === "REJECTED" ? (
                    <>
                      <p className="receiver-alert" role="alert">
                        Vente refusée par le serveur : {ticketImprimeActuel.message}. Ne créez pas un second ticket ; transmettez le numéro {ticketImprime.data.numeroTicket} à votre transporteur.
                      </p>
                      <button
                        className="receiver-link"
                        onClick={async () => {
                          if (!store || !config) return;
                          await store.retrySale(ticketImprime.data.clientVenteId);
                          await reloadSales(config.service.id);
                        }}
                      >
                        Réessayer la synchronisation
                      </button>
                    </>
                  ) : (
                    <button className="button button-primary receiver-main-action" onClick={() => void reprintSale(ticketImprime)} disabled={printerBusy}>Réimprimer</button>
                  )}
                  <button className="receiver-link" onClick={() => setTicketImprime(null)}>Fermer</button>
                </section>
              )}

              <button className="receiver-cloturer-button" onClick={() => void ouvrirCompteCloture()} disabled={loading}>
                Clôturer le trajet
              </button>
            </>
          )}

          {screen === "ticket" && venteEnPreparation && (
            <section className="receiver-card">
              <h2>Aperçu du ticket</h2>
              <TicketPreview donnees={donneesTicket(config, {
                numeroTicket: venteEnPreparation.numeroTicketProvisoire,
                jour: venteEnPreparation.jour,
                compteur: venteEnPreparation.compteur,
                troncons: venteEnPreparation.troncons,
                montantGnf: venteEnPreparation.montantGnf,
                vendueAtClient: venteEnPreparation.vendueAtClient,
              })} />
              {printerService.isAvailable() && printerStatus.state !== "CONNECTED" && (
                <p className="receiver-warning">Imprimante non connectée : la vente sera quand même enregistrée et réimprimable depuis l’historique.</p>
              )}
              <button className="button button-quiet receiver-main-action" onClick={() => { setVenteEnPreparation(null); setScreen("vente"); }} disabled={loading}>Annuler</button>
              <button className="button button-primary receiver-main-action" onClick={() => void validerEtImprimer()} disabled={loading}>
                {loading ? "Enregistrement…" : "Valider le paiement et imprimer"}
              </button>
            </section>
          )}

          {screen === "compte-cloture" && compteCloture && (
            <section className="receiver-card">
              <h2>Compte de clôture</h2>
              <p className="muted">Comptez les espèces en main, puis confirmez pour clôturer ce trajet.</p>
              <table>
                <thead><tr><th>Prix</th><th>Tickets</th><th>Sous-total</th></tr></thead>
                <tbody>
                  {compteCloture.ticketsParPrix.length ? compteCloture.ticketsParPrix.map((ligne) => (
                    <tr key={ligne.montantGnf}>
                      <td>{formatGnf(ligne.montantGnf)}</td>
                      <td>{ligne.tickets}</td>
                      <td>{formatGnf(ligne.sousTotalGnf)}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan={3}>Aucun ticket vendu sur ce trajet.</td></tr>
                  )}
                </tbody>
              </table>
              <p className="receiver-compte-total"><span>Total attendu</span><strong>{formatGnf(compteCloture.totalAttenduGnf)}</strong></p>
              <label className="field">
                Espèces comptées (GNF)
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={especesComptees}
                  onChange={(event) => setEspecesComptees(event.target.value)}
                />
              </label>
              {ecartCloture !== null && (
                <p className={`receiver-ecart ${ecartCloture < 0 ? "negative" : "positive"}`}>
                  Écart : {formatGnf(ecartCloture)}{ecartCloture < 0 ? " (manque)" : ecartCloture > 0 ? " (excédent)" : ""}
                </p>
              )}
              <button className="button button-quiet receiver-main-action" onClick={() => { setCompteCloture(null); setScreen("vente"); }} disabled={loading}>
                Annuler
              </button>
              <button
                className="button button-primary receiver-main-action"
                onClick={() => void confirmerClotureTrajet()}
                disabled={loading || especesComptees.trim() === ""}
              >
                {loading ? "Clôture…" : "Confirmer la clôture du trajet"}
              </button>
            </section>
          )}
        </>
      )}
    </ReceiverShell>
  );
}
