// Couvre l'écran receveur principal (app/receveur/page.tsx), le plus sensible de l'app (vente,
// impression, synchronisation, clôture) mais jusqu'ici sans aucun test (voir les modules voisins —
// stores, sync, impression, aperçu — qui en ont déjà). Portée volontairement limitée aux trois
// scénarios identifiés par l'audit : chemin vente → impression, anti double-appui, et idempotence
// d'une clôture déjà effectuée côté serveur (TRAJET_DEJA_CLOTURE).
import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryReceiverStore } from "../../features/receiver/memory-receiver-store.js";

function session() {
  return {
    utilisateur: {
      id: "receveur-1", nom: "Mamadou", login: "mamadou", role: "RECEVEUR",
      transporteurId: "transporteur-1", doitChangerMotDePasse: false,
    },
    accessToken: "jeton-test",
  };
}

// maxTroncons: 1 → un seul bouton de prix, pour pouvoir le cibler sans ambiguïté dans les tests.
function configuration(overrides = {}) {
  return {
    service: {
      id: "service-1",
      statut: "OUVERT",
      sens: "ALLER",
      debutAt: "2026-12-08T08:00:00.000Z",
      bus: { id: "bus-1", code: "BUS-1", nom: "Bus 1" },
      ligne: { nom: "Centre-ville", reperes: [], terminus: "Marché" },
      receveur: { id: "receveur-1", nom: "Mamadou", login: "mamadou" },
      transporteur: { nom: "Transporteur Test" },
      appareil: { id: "appareil-1", prefixeTicket: "D1" },
    },
    tarif: { montantGnf: 2000 },
    maxTroncons: 1,
    ...overrides,
  };
}

function fakePrinterService() {
  const calls = { printTicket: [] as unknown[] };
  return {
    service: {
      isAvailable: () => true,
      getState: () => ({ state: "DISCONNECTED", deviceName: null, target: null, message: null }),
      getSavedPrinter: () => null,
      subscribe: () => () => {},
      scan: async () => [],
      connect: async () => [],
      reconnect: async () => [],
      disconnect: async () => {},
      selectTarget: () => {},
      testPrint: async () => {},
      printTicket: async (ticket: unknown, options: unknown) => { calls.printTicket.push({ ticket, options }); },
    },
    calls,
  };
}

// Monte la page avec un trajet OUVERT déjà en cache local (comme un appareil qui a déjà téléchargé sa
// configuration) : évite tout appel réseau pendant l'initialisation, hors ligne comme en production.
async function monterPage(t: import("node:test").TestContext, { apiRequest, config = configuration() } = {} as {
  apiRequest?: (path: string, options?: { method?: string; body?: unknown }) => Promise<unknown>;
  config?: ReturnType<typeof configuration>;
}) {
  t.mock.module("next/navigation", {
    namedExports: { useRouter: () => ({ push: () => {}, replace: () => {} }) },
  });
  // isNativePlatform: false évite que app-updater.js (importé par page.tsx) ne tente de charger le
  // vrai plugin @capgo/capacitor-updater, incompatible avec ce Capacitor minimal mocké ; cela force
  // aussi getReceiverStore() vers MemoryReceiverStore dans le vrai module, mais cette fonction est de
  // toute façon remplacée ci-dessous.
  t.mock.module("@capacitor/core", {
    namedExports: { Capacitor: { isNativePlatform: () => false, getPlatform: () => "android" } },
  });
  t.mock.module("@capacitor/network", {
    namedExports: {
      Network: {
        getStatus: async () => ({ connected: false }),
        addListener: async () => ({ remove() {} }),
      },
    },
  });
  const store = new MemoryReceiverStore();
  await store.saveConfiguration(config);
  t.mock.module("../../features/receiver/sqlite-receiver-store.js", {
    namedExports: { getReceiverStore: async () => store },
  });
  const { service: printerService, calls: printerCalls } = fakePrinterService();
  t.mock.module("../../features/receiver/printer/printer-service.js", {
    namedExports: { printerService },
  });
  const appelsNonMockes: string[] = [];
  // t.mock.module remplace la totalité des exports du module mocké : il faut donc fournir même ceux
  // que ce test n'utilise pas (API_BASE, setSession, apiDownload), sous peine d'erreur de chargement
  // pour tout autre module du graphe qui les importerait (voir api.js pour la liste complète).
  t.mock.module("../../services/api.js", {
    namedExports: {
      API_BASE: "http://localhost:3001/api",
      getSession: () => session(),
      setSession: () => {},
      restoreSession: async () => session(),
      clearSession: () => {},
      apiDownload: async () => { throw new Error("apiDownload non mocké dans ce test."); },
      apiRequest: async (path: string, options: { method?: string; body?: unknown } = {}) => {
        if (apiRequest) return apiRequest(path, options);
        appelsNonMockes.push(`${options.method ?? "GET"} ${path}`);
        throw new Error(`apiRequest non mocké dans ce test : ${options.method ?? "GET"} ${path}`);
      },
    },
  });

  // Requête de cache-busting : sans elle, un test qui importe page.tsx une 2e fois récupère le
  // module déjà chargé par un test précédent, lié aux mocks (store, printerService) de CE test
  // précédent plutôt qu'aux mocks tout juste posés ci-dessus — source de faux positifs/négatifs
  // silencieux (store vide, impression jamais comptée) et d'avertissements React en cascade.
  const { default: ReceiverPage } = await import(`../../app/receveur/page.tsx?t=${Date.now()}-${Math.random()}`);
  render(<ReceiverPage />);
  // L'initialisation (getReceiverStore, lecture de la configuration en cache, Network.getStatus) est
  // asynchrone : attendre l'affichage de l'écran de vente avant toute interaction. "Clôturer le
  // trajet" n'apparaît que sur cet écran, une fois la configuration chargée.
  await waitFor(() => assert.ok(screen.getByText("Clôturer le trajet")));
  return { store, printerCalls, appelsNonMockes };
}

test("vente → impression : choisir un prix, valider, crée la vente et déclenche l'impression", async (t) => {
  try {
    const { store, printerCalls } = await monterPage(t);

    // L'aperçu (peekNextTicketNumber) ne doit rien consommer : on clique ensuite directement.
    fireEvent.click(screen.getByText(/1 tronçon/).closest("button")!);
    await waitFor(() => assert.ok(screen.getByText("Valider le paiement et imprimer")));

    fireEvent.click(screen.getByText("Valider le paiement et imprimer"));

    await waitFor(async () => {
      const ventes = await store.getSales();
      assert.equal(ventes.length, 1);
    });
    const [vente] = await store.getSales();
    assert.equal(vente.data.serviceId, "service-1");
    assert.equal(vente.data.montantGnf, 2000);
    assert.equal(printerCalls.printTicket.length, 1);
    // Retour à l'écran de vente après impression, avec le ticket imprimé visible dans l'historique.
    await waitFor(() => assert.ok(screen.getByText(/imprimé\.$/)));
  } finally {
    cleanup();
  }
});

test("anti double-appui : deux validations quasi simultanées ne créent qu'une seule vente", async (t) => {
  try {
    const { store, printerCalls } = await monterPage(t);

    fireEvent.click(screen.getByText(/1 tronçon/).closest("button")!);
    await waitFor(() => assert.ok(screen.getByText("Valider le paiement et imprimer")));

    // Deux clics synchrones, sans attente entre eux : le second atteint validerEtImprimer() avant
    // que la première exécution n'ait eu la main pour vider validationEnCoursRef dans son finally
    // (qui ne s'exécute qu'après les await internes de createSale/printTicket). C'est exactement le
    // scénario que validationEnCoursRef (voir page.tsx) doit intercepter — pas la seule désactivation
    // du bouton, qui est une protection plus superficielle et dépendante du moment où React re-rend.
    const bouton = screen.getByText("Valider le paiement et imprimer");
    fireEvent.click(bouton);
    fireEvent.click(bouton);

    await waitFor(async () => {
      const ventes = await store.getSales();
      assert.equal(ventes.length, 1);
    });
    assert.equal(printerCalls.printTicket.length, 1);
  } finally {
    cleanup();
  }
});

test("une clôture refusée en TRAJET_DEJA_CLOTURE (double appui ou reprise réseau) est traitée comme une réussite", async (t) => {
  try {
    const appelsCloture: string[] = [];
    await monterPage(t, {
      apiRequest: async (path, options = {}) => {
        const method = options.method ?? "GET";
        if (method === "GET" && path.endsWith("/compte-cloture")) {
          return { ticketsParPrix: [], totalAttenduGnf: 0 };
        }
        if (method === "POST" && path.endsWith("/cloture")) {
          appelsCloture.push(path);
          const erreur = new Error("Ce trajet est déjà clôturé.") as Error & { code?: string };
          erreur.code = "TRAJET_DEJA_CLOTURE";
          throw erreur;
        }
        if (method === "GET" && path === "/lignes") {
          return { lignes: [] };
        }
        throw new Error(`apiRequest non mocké dans ce test : ${method} ${path}`);
      },
    });

    fireEvent.click(screen.getByText("Clôturer le trajet"));
    await waitFor(() => assert.ok(screen.getByLabelText(/Espèces comptées/)));
    fireEvent.change(screen.getByLabelText(/Espèces comptées/), { target: { value: "0" } });

    fireEvent.click(screen.getByText("Confirmer la clôture du trajet"));

    // Traité comme un succès (pas de message d'erreur) : retour à l'écran d'ouverture de trajet
    // puisque confirmerClotureTrajet() vide `config` après une clôture réussie — ou déjà faite.
    await waitFor(() => assert.ok(screen.getByText("Trajet clôturé. Ouvrez un nouveau trajet ou clôturez la journée.")));
    // Un seul rôle "alert" dans le DOM : le bandeau permanent "Mode navigateur" (toujours affiché en
    // dehors de l'app native, voir page.tsx). S'il y en avait un second, ce serait le bandeau
    // d'erreur déclenché par `error` — donc la preuve qu'une erreur a bien été affichée à l'écran.
    assert.equal(screen.getAllByRole("alert").length, 1);
    assert.equal(appelsCloture.length, 1);
  } finally {
    cleanup();
  }
});
