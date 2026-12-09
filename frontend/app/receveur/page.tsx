"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Network } from "@capacitor/network";
import { buildPriceButtons, calculateFareByTroncons } from "../../../shared/fare.js";
import { formatGnf } from "../../../shared/admin-utils.js";
import { apiRequest, clearSession, getSession, restoreSession } from "../../services/api.js";
import { confirmerDemarrageApp, verifierMiseAJour } from "../../features/receiver/app-updater.js";
import { getReceiverStore } from "../../features/receiver/sqlite-receiver-store.js";
import { printerService } from "../../features/receiver/printer/printer-service.js";
import { useReceiverPrinter } from "../../features/receiver/useReceiverPrinter";
import ReceiverPrinterPanel from "../../features/receiver/ReceiverPrinterPanel";
import JourneesEcran from "../../features/receiver/JourneesEcran";
import HistoriqueEcran from "../../features/receiver/HistoriqueEcran";
import { construireTicket } from "../../features/receiver/ticket/construireTicket.js";
import { dateAffichageConakry, heureAffichageConakry } from "../../features/receiver/ticket/jour-conakry.js";
import TicketPreview from "../../features/receiver/ticket/TicketPreview";
import ReceiverShell, { type ReceiverPage } from "../../features/receiver/ReceiverShell";
import type {
  CompteCloture, Configuration, EtatJournee, LigneDisponible, RapportJournalier,
  ReceiverSession, ReceiverStore, StoredSale, TicketsParPrixLigne, VenteEnPreparation,
} from "../../features/receiver/types";

// Le numéro de ticket est {codeBus}-{préfixeAppareil}-{AAAAMMJJ}-{compteur sur 4 chiffres}. Le
// compteur est toujours exactement 4 chiffres en fin de chaîne et le jour les 8 chiffres juste
// avant : on les retrouve ainsi même si le code bus ou le préfixe de l'appareil contiennent
// eux-mêmes des tirets, plutôt que de découper sur les tirets.
function extraireJourEtCompteur(numeroTicket: string) {
  return { jour: numeroTicket.slice(0, -5).slice(-8), compteur: numeroTicket.slice(-4) };
}

const newUuid = () => globalThis.crypto.randomUUID();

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
  // Fermée une fois par le receveur, pour toute la session (pas de persistance : on veut la revoir
  // après un rechargement, puisque c'est justement à ce moment-là que les ventes non natives se perdent).
  const [browserModeAlertClosed, setBrowserModeAlertClosed] = useState(false);
  const syncRef = useRef<() => void>(() => {});
  const {
    printerStatus, printerDevices, printerTargets, paperWidthMm, setPaperWidthMm,
    printerBusy, setPrinterBusy, printerError, setPrinterError, printerDetailsRef,
    searchPrinters, connectPrinter, reconnectPrinter, disconnectPrinter, testPrint,
  } = useReceiverPrinter(setNotice);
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

  // La clôture de journée exige le serveur : on rafraîchit son état chaque fois que la page
  // « Journées » redevient visible et que la connexion revient (l'état indique lui-même si un trajet
  // encore ouvert empêche la clôture, voir backend/src/services/journees.js, etatJournee).
  useEffect(() => {
    if (page === "journees" && online) void chargerEtatJournee();
  }, [page, online]);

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

    // Avant tout appel réseau, sous peine de retour automatique au bundle précédent (voir
    // features/receiver/app-updater.js) : appelé en tout premier, synchrone jusqu'à son premier await.
    void confirmerDemarrageApp();

    async function initialize() {
      try {
        const receiverStore = await getReceiverStore();
        if (!active) return;
        setStore(receiverStore);

        let savedSession = getSession() as ReceiverSession | null;
        const status = await Network.getStatus();
        // Le stockage local peut être vide sans que la session serveur soit terminée (voir
        // services/api.js:restoreSession) : un appareil mobile vide plus facilement son stockage
        // qu'il ne perd son cookie de renouvellement (30 jours). On ne tente ça que si le réseau est
        // là : hors ligne, attendre /auth/refresh retarderait l'ouverture de l'appli, contraire à la
        // règle « jamais de perte de ventes hors ligne ».
        if (!savedSession && status.connected) {
          savedSession = await restoreSession() as ReceiverSession | null;
        }
        if (!active) return;
        if (savedSession?.utilisateur.doitChangerMotDePasse) {
          // Le serveur bloque de toute façon toute autre route tant que ce n'est pas réglé (voir
          // middleware/authenticate.js) : inutile d'ouvrir l'écran de vente avant.
          router.push("/changer-mot-de-passe");
          return;
        } else if (savedSession?.utilisateur.role === "RECEVEUR") {
          setCurrentSession(savedSession);
          await chercherTrajetOuvert(receiverStore);
          setOnline(status.connected);
          if (status.connected) {
            syncRef.current();
            void verifierMiseAJour();
          }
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
      if (status.connected) {
        syncRef.current();
        void verifierMiseAJour();
      }
    }).then((listener) => {
      networkListener = listener;
    }).catch((networkError: unknown) => {
      setError(networkError instanceof Error ? networkError.message : "État du réseau indisponible.");
    });

    const onOnline = () => {
      setOnline(true);
      syncRef.current();
      void verifierMiseAJour();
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

  // Relance la synchronisation d'une vente refusée, depuis l'historique du trajet (voir HistoriqueEcran.tsx).
  async function retrySaleFromHistorique(sale: StoredSale) {
    if (!store || !config) return;
    await store.retrySale(sale.data.clientVenteId);
    await reloadSales(config.service.id);
  }

  async function choisirPrix(troncons: number) {
    if (!config || !store) return;
    const fare = calculateFareByTroncons({ troncons, unitFareGnf: config.tarif.montantGnf, maxTroncons: config.maxTroncons });
    // L'heure est figée ici (et réutilisée à la validation) pour que l'aperçu et le papier imprimé
    // affichent exactement la même date/heure. Le numéro est seulement « regardé » (peek) : rien
    // n'est consommé avant la validation, conformément au cahier des charges.
    const vendueAtClient = new Date().toISOString();
    const apercu = await store.peekNextTicketNumber(config.service.bus.code, config.service.appareil?.prefixeTicket ?? "", vendueAtClient);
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
        prefixeAppareil: config.service.appareil.prefixeTicket,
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

  const printerPanel = (
    <ReceiverPrinterPanel
      printerDetailsRef={printerDetailsRef}
      printerStatus={printerStatus}
      printerDevices={printerDevices}
      printerTargets={printerTargets}
      paperWidthMm={paperWidthMm}
      setPaperWidthMm={setPaperWidthMm}
      printerBusy={printerBusy}
      printerError={printerError}
      setPrinterError={setPrinterError}
      searchPrinters={searchPrinters}
      connectPrinter={connectPrinter}
      reconnectPrinter={reconnectPrinter}
      disconnectPrinter={disconnectPrinter}
      testPrint={testPrint}
    />
  );

  return (
    <ReceiverShell
      page={page}
      onNavigate={(nextPage) => {
        // Un montant déjà tapé sur l'écran de compte de clôture est un vrai travail (compter les
        // espèces à la main) : un tap accidentel sur la sidebar ne doit pas l'effacer sans prévenir.
        if (nextPage !== "vente" && screen === "compte-cloture" && especesComptees.trim() !== "") {
          if (!window.confirm("Le comptage de caisse en cours n'est pas enregistré. Changer de page l'effacera. Continuer ?")) {
            return;
          }
        }
        setPage(nextPage);
        // En quittant la page Vente par la sidebar, on abandonne un aperçu ou un compte de clôture en
        // cours (rien n'était encore enregistré) pour ne pas retomber dessus au retour sur la page.
        if (nextPage !== "vente") { setScreen("vente"); setVenteEnPreparation(null); setCompteCloture(null); setEspecesComptees(""); }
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
      {!isNativeApp && !browserModeAlertClosed && (
        <div className="receiver-alert" role="alert">
          Mode navigateur : rien n’est enregistré de façon durable ici (ventes perdues au rechargement).
          Utilisez l’application Android pour vendre de vrais tickets.
          <button onClick={() => setBrowserModeAlertClosed(true)} aria-label="Fermer">×</button>
        </div>
      )}
      {(error || notice) && (
        <div className="receiver-banner-stack">
          {error && <div className="receiver-alert" role="alert">{error}<button onClick={() => setError("")} aria-label="Fermer">×</button></div>}
          {notice && <div className="receiver-notice" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Fermer">×</button></div>}
        </div>
      )}

      {page === "journees" ? (
        <JourneesEcran
          rapportAffiche={rapportAffiche}
          etatJournee={etatJournee}
          online={online}
          loading={loading}
          onCloturerJournee={() => void clotureJournee()}
          onVoirDernierRapport={() => void voirDernierRapport()}
          onFermerRapport={() => setRapportAffiche(null)}
        />
      ) : page === "historique" ? (
        <HistoriqueEcran
          currentSales={currentSales}
          hasConfig={Boolean(config)}
          printerBusy={printerBusy}
          printerConnected={printerStatus.state === "CONNECTED"}
          onRetrySale={(sale) => void retrySaleFromHistorique(sale)}
          onReprintSale={(sale) => void reprintSale(sale)}
        />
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
