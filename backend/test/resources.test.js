// Couvre les routes CRUD de resources.js, seulement effleurées par integration.test.js.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("routes CRUD de resources.js : permissions, validations et contraintes", { skip: !integrationEnabled }, async (context) => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `Ressources ${suffix}` } });
  const owner = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `owner-${suffix}`, nom: "Transporteur", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });
  const manager = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `manager-${suffix}`, nom: "Gestionnaire", motDePasseHash: passwordHash, role: "GESTIONNAIRE" },
  });
  const receiverA = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `receiverA-${suffix}`, nom: "Receveur A", motDePasseHash: passwordHash, role: "RECEVEUR" },
  });
  const receiverB = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `receiverB-${suffix}`, nom: "Receveur B", motDePasseHash: passwordHash, role: "RECEVEUR" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (account) => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: account.login, motDePasse: password }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).accessToken;
  };
  const request = (path, token, method, body) => fetch(`${baseUrl}${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  // Variables partagées entre plusieurs sous-tests ci-dessous (créées dans l'un, réutilisées dans un
  // autre) : déclarées ici pour rester visibles d'un sous-test à l'autre malgré leur portée de fonction.
  let ownerToken;
  let managerToken;
  let line;
  let service;
  let firstDevice;
  let receiverBToken;
  let secondBus;
  let openedService;
  let receiverAToken;

  try {
    ownerToken = await login(owner);
    managerToken = await login(manager);

    await context.test("un gestionnaire ne peut créer ou modifier que des comptes receveur", async () => {
      // Un gestionnaire ne peut créer que des comptes receveur (hypothèse retenue au cahier des charges §2).
      const refusedRole = await request("/utilisateurs", managerToken, "POST", {
        nom: "Refusé", role: "GESTIONNAIRE",
      });
      assert.equal(refusedRole.status, 403);
      const acceptedRole = await request("/utilisateurs", managerToken, "POST", {
        nom: "Receveur créé par gestionnaire", role: "RECEVEUR",
      });
      assert.equal(acceptedRole.status, 201);
      assert.equal(typeof (await acceptedRole.json()).utilisateur.motDePasseGenere, "string");

      // Un gestionnaire ne peut pas modifier un compte qui n'est pas un receveur.
      const refusedPatch = await request(`/utilisateurs/${owner.id}`, managerToken, "PATCH", { nom: "Tentative" });
      assert.equal(refusedPatch.status, 403);
    });

    await context.test("l'éditeur de ligne valide les positions et expose les deux termini", async () => {
      // L'éditeur de ligne refuse des positions non strictement croissantes.
      const invalidLine = await request("/lignes", ownerToken, "POST", {
        nom: `Ligne invalide ${suffix}`,
        reperes: [{ nom: "A", position: 0 }, { nom: "B", position: 0 }],
      });
      assert.equal(invalidLine.status, 400);

      const lineResponse = await request("/lignes", ownerToken, "POST", {
        nom: `Ligne ${suffix}`,
        reperes: [{ nom: "Départ", position: 0 }, { nom: "Arrivée", position: 5 }],
      });
      assert.equal(lineResponse.status, 201);
      line = (await lineResponse.json()).ligne;
      assert.equal(line.reperes.length, 2);

      // GET /lignes expose les deux termini possibles (début/fin), pour l'écran « ouvrir un trajet ».
      const linesList = await request("/lignes", ownerToken);
      const lineWithTermini = (await linesList.json()).lignes.find((candidate) => candidate.id === line.id);
      assert.deepEqual(lineWithTermini.termini, [{ sens: "ALLER", nom: "Arrivée" }, { sens: "RETOUR", nom: "Départ" }]);
    });

    await context.test("un bus avec un service ne peut pas être supprimé", async () => {
      const busResponse = await request("/bus", ownerToken, "POST", { code: `B-${suffix}`, nom: "Bus de test" });
      assert.equal(busResponse.status, 201);
      const bus = (await busResponse.json()).bus;

      const serviceResponse = await request("/services", ownerToken, "POST", {
        receveurId: receiverA.id, busId: bus.id, ligneId: line.id, sens: "ALLER",
      });
      assert.equal(serviceResponse.status, 201);
      service = (await serviceResponse.json()).service;

      const deleteBus = await request(`/bus/${bus.id}`, ownerToken, "DELETE");
      assert.equal(deleteBus.status, 409);
      assert.equal((await deleteBus.json()).code, "BUS_AVEC_SERVICES");
    });

    await context.test("validation du préfixe de ticket et attribution d'un appareil à un receveur", async () => {
      // Le préfixe de ticket doit respecter le format attendu par les imprimés hors ligne.
      const invalidDevice = await request("/appareils", ownerToken, "POST", { prefixeTicket: "abc!", nom: "Appareil invalide" });
      assert.equal(invalidDevice.status, 400);

      // Un receveur actif ne peut pas être attribué à deux appareils en même temps.
      firstDevice = await request("/appareils", ownerToken, "POST", {
        prefixeTicket: `D1${suffix.slice(0, 4).toUpperCase()}`, nom: "Appareil 1", receveurId: receiverB.id,
      });
      assert.equal(firstDevice.status, 201);

      const conflictingDevice = await request("/appareils", ownerToken, "POST", {
        prefixeTicket: `D2${suffix.slice(0, 4).toUpperCase()}`, nom: "Appareil 2", receveurId: receiverB.id,
      });
      assert.equal(conflictingDevice.status, 409);
      assert.equal((await conflictingDevice.json()).code, "RECEVEUR_DEJA_ATTRIBUE");
    });

    await context.test("un receveur sans bus attribué ne peut pas ouvrir de trajet", async () => {
      // Un receveur sans bus attribué ne peut pas ouvrir de trajet : le bus n'est jamais choisi par lui.
      receiverBToken = await login(receiverB);
      const noBusAttributed = await request("/services", receiverBToken, "POST", { ligneId: line.id, sens: "ALLER" });
      assert.equal(noBusAttributed.status, 422);
      assert.equal((await noBusAttributed.json()).code, "BUS_NON_ATTRIBUE");
    });

    await context.test("un bus ne peut être attribué qu'à un seul receveur actif à la fois", async () => {
      // Un second bus, distinct de celui déjà utilisé par le trajet ouvert de receiverA (cf. serviceResponse).
      const secondBusResponse = await request("/bus", ownerToken, "POST", { code: `B2-${suffix}`, nom: "Bus de test 2" });
      assert.equal(secondBusResponse.status, 201);
      secondBus = (await secondBusResponse.json()).bus;

      // Un bus ne peut être attribué qu'à un seul receveur actif à la fois (même règle que les appareils).
      const attributeBus = await request(`/utilisateurs/${receiverB.id}`, ownerToken, "PATCH", { busId: secondBus.id });
      assert.equal(attributeBus.status, 200);
      const secondReceiverSameBus = await request(`/utilisateurs/${receiverA.id}`, ownerToken, "PATCH", { busId: secondBus.id });
      assert.equal(secondReceiverSameBus.status, 409);
      assert.equal((await secondReceiverSameBus.json()).code, "BUS_DEJA_ATTRIBUE");
    });

    await context.test("un receveur avec bus attribué ouvre un trajet, sans pouvoir en ouvrir un second", async () => {
      // Avec son bus attribué, le receveur ouvre un trajet avec seulement ligne + terminus (sens).
      const openedByReceiver = await request("/services", receiverBToken, "POST", { ligneId: line.id, sens: "RETOUR" });
      assert.equal(openedByReceiver.status, 201);
      openedService = (await openedByReceiver.json()).service;
      assert.equal(openedService.busId, secondBus.id);

      // Un deuxième trajet ne peut pas s'ouvrir sur le même bus/receveur tant que le premier est ouvert.
      const secondOpenSameReceiver = await request("/services", receiverBToken, "POST", { ligneId: line.id, sens: "ALLER" });
      assert.equal(secondOpenSameReceiver.status, 409);
      assert.equal((await secondOpenSameReceiver.json()).code, "TRAJET_DEJA_OUVERT");
    });

    await context.test("GET /bus et GET /services sont paginés, et un receveur n'y voit que ses trajets", async () => {
      // GET /bus est paginé (comme /ventes, /journal-audit, /journees) : page 1 et page 2 à une
      // entrée par page renvoient chacune un bus différent, et total compte les deux.
      const busPage1 = await request("/bus?page=1&limit=1", ownerToken);
      const busPage1Data = await busPage1.json();
      assert.equal(busPage1Data.total, 2);
      assert.equal(busPage1Data.bus.length, 1);
      const busPage2 = await request("/bus?page=2&limit=1", ownerToken);
      const busPage2Data = await busPage2.json();
      assert.equal(busPage2Data.bus.length, 1);
      assert.notEqual(busPage1Data.bus[0].id, busPage2Data.bus[0].id);

      // GET /services est paginé comme /bus (même convention), et un receveur n'y voit jamais le
      // service d'un autre receveur du même transporteur : à ce stade, receiverA et receiverB ont chacun
      // un trajet ouvert (serviceResponse et openedByReceiver plus haut).
      const servicesPage1 = await request("/services?page=1&limit=1", ownerToken);
      const servicesPage1Data = await servicesPage1.json();
      assert.equal(servicesPage1Data.total, 2);
      assert.equal(servicesPage1Data.services.length, 1);
      const servicesPage2 = await request("/services?page=2&limit=1", ownerToken);
      const servicesPage2Data = await servicesPage2.json();
      assert.equal(servicesPage2Data.services.length, 1);
      assert.notEqual(servicesPage1Data.services[0].id, servicesPage2Data.services[0].id);

      receiverAToken = await login(receiverA);
      const servicesForReceiverA = await request("/services", receiverAToken, "GET");
      const receiverAServices = (await servicesForReceiverA.json()).services;
      assert.ok(receiverAServices.every((service) => service.receveurId === receiverA.id));
      assert.ok(!receiverAServices.some((service) => service.receveurId === receiverB.id));
    });

    await context.test("PATCH /services/:id (arrêt administratif) : idempotence et isolation par receveur", async () => {
      // PATCH /services/:id (arrêt administratif) : succès une première fois, 409 explicite au second
      // appui (double-clic), et un receveur ne peut pas terminer le trajet d'un autre receveur du même
      // transporteur (serviceResponse appartient à receiverA, jamais à receiverB).
      const terminate = await request(`/services/${service.id}`, ownerToken, "PATCH", { statut: "TERMINE" });
      assert.equal(terminate.status, 200);
      assert.equal((await terminate.json()).service.statut, "TERMINE");
      const terminateAgain = await request(`/services/${service.id}`, ownerToken, "PATCH", { statut: "TERMINE" });
      assert.equal(terminateAgain.status, 409);
      assert.equal((await terminateAgain.json()).code, "SERVICE_TERMINE");
      const terminateByWrongReceiver = await request(`/services/${openedService.id}`, receiverAToken, "PATCH", { statut: "TERMINE" });
      assert.equal(terminateByWrongReceiver.status, 404);
      assert.equal((await terminateByWrongReceiver.json()).code, "SERVICE_INTROUVABLE");
    });

    await context.test("POST /tarifs est réservé au transporteur, et l'historique reste trié par date", async () => {
      // POST /tarifs est réservé au transporteur : un gestionnaire n'y a jamais accès (voir
      // backend/src/config/business.js, PERMISSIONS.tarifs), même s'il peut gérer bus/lignes/comptes.
      const refusedTariff = await request("/tarifs", managerToken, "POST", {
        montantGnf: 2500, dateEffet: new Date(0).toISOString(),
      });
      assert.equal(refusedTariff.status, 403);

      // Un nouveau tarif daté s'ajoute à l'historique sans modifier les précédents, et la liste reste
      // triée du plus récent au plus ancien (voir routes/tarifs.js, orderBy dateEffet desc).
      const olderTariff = await request("/tarifs", ownerToken, "POST", {
        montantGnf: 1500, dateEffet: new Date(Date.UTC(2026, 0, 1)).toISOString(),
      });
      assert.equal(olderTariff.status, 201);
      const newerTariff = await request("/tarifs", ownerToken, "POST", {
        montantGnf: 2500, dateEffet: new Date(Date.UTC(2026, 5, 1)).toISOString(),
      });
      assert.equal(newerTariff.status, 201);
      const tariffList = await request("/tarifs", ownerToken);
      const tariffs = (await tariffList.json()).tarifs;
      assert.equal(tariffs[0].montantGnf, 2500);
      assert.equal(tariffs[1].montantGnf, 1500);
    });

    await context.test("GET /ventes/:id suit la même règle d'isolation que /services", async () => {
      // GET /ventes/:id suit la même règle d'isolation que /services : un receveur ne voit jamais la
      // vente d'un autre receveur du même transporteur, le transporteur voit tout son tenant.
      const device = (await firstDevice.json()).appareil;
      const vente = await prisma.vente.create({
        data: {
          transporteurId: carrier.id,
          clientVenteId: globalThis.crypto.randomUUID(),
          numeroTicket: `TEST-${suffix}-0001`,
          ligneNom: line.nom,
          busCode: secondBus.code,
          receveurNom: receiverB.nom,
          serviceId: openedService.id,
          receveurId: receiverB.id,
          appareilId: device.id,
          sens: "RETOUR",
          troncons: 1,
          prixUnitaireGnf: 2000,
          montantGnf: 2000,
          vendueAtClient: new Date(),
        },
      });
      const saleForOwner = await request(`/ventes/${vente.id}`, ownerToken);
      assert.equal(saleForOwner.status, 200);
      assert.equal((await saleForOwner.json()).vente.id, vente.id);
      const saleForOwnReceiver = await request(`/ventes/${vente.id}`, receiverBToken);
      assert.equal(saleForOwnReceiver.status, 200);
      const saleForOtherReceiver = await request(`/ventes/${vente.id}`, receiverAToken);
      assert.equal(saleForOtherReceiver.status, 404);
      assert.equal((await saleForOtherReceiver.json()).code, "VENTE_INTROUVABLE");
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$transaction([
      prisma.vente.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.service.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.repere.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.ligne.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.bus.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.appareil.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.tarifTransporteur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.journalAudit.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});
