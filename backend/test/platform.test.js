// Couvre l'espace plateforme (création/gestion des transporteurs, réservée à ADMIN_PLATEFORME),
// jamais exercé par la vraie route ailleurs (les autres tests créent leurs transporteurs directement
// via Prisma), ainsi que le cloisonnement du journal d'audit entre transporteurs.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("espace plateforme : création de transporteur, droits et cloisonnement du journal d'audit", { skip: !integrationEnabled }, async (context) => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const platformAdmin = await prisma.utilisateur.create({
    data: { login: `admin-${suffix}`, nom: "Admin plateforme", motDePasseHash: passwordHash, role: "ADMIN_PLATEFORME" },
  });
  // Un transporteur existant, pour vérifier qu'un compte TRANSPORTEUR ordinaire n'a pas accès à
  // l'espace plateforme et ne voit jamais les événements d'audit d'un autre transporteur.
  const existingCarrier = await prisma.transporteur.create({ data: { nom: `Existant ${suffix}` } });
  const existingOwner = await prisma.utilisateur.create({
    data: {
      transporteurId: existingCarrier.id, login: `owner-${suffix}`, nom: "Transporteur existant",
      motDePasseHash: passwordHash, role: "TRANSPORTEUR",
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (account, motDePasse = password) => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: account.login, motDePasse }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).accessToken;
  };
  const request = (path, token, method, body) => fetch(`${baseUrl}${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  let createdCarrierId;
  // Partagés entre plusieurs sous-tests ci-dessous (produits par l'un, relus par d'autres) : déclarés
  // ici pour rester visibles d'un sous-test à l'autre malgré leur portée de fonction.
  let created;
  let newOwner;
  let newOwnerToken;

  try {
    const adminToken = await login(platformAdmin);
    const ownerToken = await login(existingOwner);
    const unknownId = "00000000-0000-4000-8000-000000000000";

    await context.test("un compte transporteur ordinaire n'a pas accès à l'espace plateforme", async () => {
      const forbiddenList = await request("/transporteurs", ownerToken);
      assert.equal(forbiddenList.status, 403);
      const forbiddenCreate = await request("/transporteurs", ownerToken, "POST", {
        nom: "Tentative", nomPrincipal: "X",
      });
      assert.equal(forbiddenCreate.status, 403);
    });

    await context.test("création d'un transporteur par la vraie route : identifiants générés par le serveur, connexion immédiate, audit", async () => {
      // Création d'un nouveau transporteur et de son compte principal, par la vraie route : le serveur
      // génère lui-même l'identifiant et le mot de passe (voir utils/generate-login.js et
      // utils/generate-password.js), jamais la plateforme.
      const createResponse = await request("/transporteurs", adminToken, "POST", {
        nom: `Nouveau ${suffix}`,
        nomPrincipal: "Responsable",
      });
      assert.equal(createResponse.status, 201);
      created = await createResponse.json();
      createdCarrierId = created.transporteur.id;
      assert.equal(created.transporteur.nom, `Nouveau ${suffix}`);
      assert.equal(created.comptePrincipal.role, "TRANSPORTEUR");
      assert.match(created.comptePrincipal.login, /^tra-[a-z]{5}\d{2}$/);
      assert.equal(typeof created.comptePrincipal.motDePasseGenere, "string");

      // Le compte principal créé peut se connecter immédiatement avec le mot de passe généré.
      newOwner = await prisma.utilisateur.findUnique({ where: { id: created.comptePrincipal.id } });
      newOwnerToken = await login(newOwner, created.comptePrincipal.motDePasseGenere);
      const meResponse = await request("/auth/me", newOwnerToken);
      assert.equal((await meResponse.json()).utilisateur.transporteurId, createdCarrierId);

      // La création est journalisée, rattachée au nouveau transporteur créé.
      const auditOfNewCarrier = await prisma.journalAudit.findFirst({
        where: { transporteurId: createdCarrierId, action: "TRANSPORTEUR_CREE" },
      });
      assert.ok(auditOfNewCarrier);
    });

    await context.test("réinitialisation du mot de passe du compte principal révoque l'ancien et impose un changement", async () => {
      // Réinitialisation du mot de passe du compte principal : un nouveau mot de passe est généré par le
      // serveur (jamais choisi par la plateforme), l'ancien cesse immédiatement de fonctionner, et le
      // changement est imposé à la prochaine connexion (même raisonnement qu'à la création).
      const resetResponse = await request(`/transporteurs/${createdCarrierId}`, adminToken, "PATCH", { reinitialiserMotDePasse: true });
      assert.equal(resetResponse.status, 200);
      const resetBody = await resetResponse.json();
      assert.equal(resetBody.comptePrincipal.id, created.comptePrincipal.id);
      assert.equal(typeof resetBody.comptePrincipal.motDePasseGenere, "string");
      assert.notEqual(resetBody.comptePrincipal.motDePasseGenere, created.comptePrincipal.motDePasseGenere);

      const oldPasswordLogin = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ login: newOwner.login, motDePasse: created.comptePrincipal.motDePasseGenere }),
      });
      assert.equal(oldPasswordLogin.status, 401);

      const resetOwnerToken = await login(newOwner, resetBody.comptePrincipal.motDePasseGenere);
      const meAfterReset = await request("/auth/me", resetOwnerToken);
      assert.equal((await meAfterReset.json()).utilisateur.doitChangerMotDePasse, true);

      const resetAudit = await prisma.journalAudit.findFirst({
        where: { transporteurId: createdCarrierId, action: "UTILISATEUR_MODIFIE", entiteId: created.comptePrincipal.id },
      });
      assert.ok(resetAudit);
    });

    await context.test("désactivation d'un transporteur : accès coupé immédiatement, et 404 propre pour un identifiant inconnu", async () => {
      // Un identifiant de transporteur inconnu reste un 404 propre, y compris pour une réinitialisation.
      const resetUnknown = await request(`/transporteurs/${unknownId}`, adminToken, "PATCH", { reinitialiserMotDePasse: true });
      assert.equal(resetUnknown.status, 404);

      // Désactivation : la réponse reflète le changement, et un identifiant inconnu reste un 404 propre.
      const deactivate = await request(`/transporteurs/${createdCarrierId}`, adminToken, "PATCH", { actif: false });
      assert.equal(deactivate.status, 200);
      assert.equal((await deactivate.json()).transporteur.actif, false);
      const notFound = await request(`/transporteurs/${unknownId}`, adminToken, "PATCH", { actif: true });
      assert.equal(notFound.status, 404);

      // Un compte du transporteur désactivé perd l'accès dès son prochain appel authentifié (voir
      // middleware/authenticate.js, qui revérifie Transporteur.actif à chaque requête).
      const afterDeactivation = await request("/auth/me", newOwnerToken);
      assert.equal(afterDeactivation.status, 401);
      assert.equal((await afterDeactivation.json()).code, "COMPTE_INACTIF");
    });

    await context.test("cloisonnement du journal d'audit : un transporteur ne voit jamais les événements d'un autre", async () => {
      const existingCarrierAudit = await request("/journal-audit", ownerToken);
      const existingEvents = (await existingCarrierAudit.json()).evenements;
      assert.ok(!existingEvents.some((event) => event.action === "TRANSPORTEUR_CREE"));
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    if (createdCarrierId) {
      await prisma.$transaction([
        prisma.journalAudit.deleteMany({ where: { transporteurId: createdCarrierId } }),
        prisma.jetonRefresh.deleteMany({ where: { transporteurId: createdCarrierId } }),
        prisma.utilisateur.deleteMany({ where: { transporteurId: createdCarrierId } }),
        prisma.transporteur.delete({ where: { id: createdCarrierId } }),
      ]);
    }
    await prisma.$transaction([
      prisma.journalAudit.deleteMany({ where: { transporteurId: existingCarrier.id } }),
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: existingCarrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: existingCarrier.id } }),
      prisma.transporteur.delete({ where: { id: existingCarrier.id } }),
    ]);
    await prisma.utilisateur.delete({ where: { id: platformAdmin.id } });
  }
});

test("/transporteurs/stats : agrégat multi-tenant réservé à la plateforme", { skip: !integrationEnabled }, async (context) => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const platformAdmin = await prisma.utilisateur.create({
    data: { login: `stats-admin-${suffix}`, nom: "Admin plateforme", motDePasseHash: passwordHash, role: "ADMIN_PLATEFORME" },
  });

  // Transporteur A : actif, une vente valide et une vente annulée (plus récente) sur la période.
  const carrierA = await prisma.transporteur.create({ data: { nom: `StatsA ${suffix}` } });
  const receiverA = await prisma.utilisateur.create({
    data: { transporteurId: carrierA.id, login: `receiverA-${suffix}`, nom: "Receveur A", motDePasseHash: passwordHash, role: "RECEVEUR" },
  });
  const busA = await prisma.bus.create({ data: { transporteurId: carrierA.id, code: `A-${suffix}`, nom: "Bus A" } });
  const lineA = await prisma.ligne.create({
    data: {
      transporteurId: carrierA.id,
      nom: `LigneA ${suffix}`,
      reperes: { create: [
        { transporteurId: carrierA.id, nom: "Départ", position: 0 },
        { transporteurId: carrierA.id, nom: "Arrivée", position: 3 },
      ] },
    },
  });
  const deviceA = await prisma.appareil.create({
    data: { transporteurId: carrierA.id, prefixeTicket: `SA${suffix.slice(0, 3).toUpperCase()}`, nom: "Appareil A", receveurId: receiverA.id },
  });
  const now = new Date();
  const serviceA = await prisma.service.create({
    data: {
      transporteurId: carrierA.id, receveurId: receiverA.id, busId: busA.id, ligneId: lineA.id, appareilId: deviceA.id,
      sens: "ALLER", debutAt: now, ligneNomSnapshot: lineA.nom, busCodeSnapshot: busA.code, reperesSnapshot: [],
      tarifUnitaireGnfSnapshot: 2000,
    },
  });
  const jour = now.toISOString().slice(0, 10).replace(/-/g, "");
  await prisma.vente.create({
    data: {
      transporteurId: carrierA.id, clientVenteId: randomUUID(), numeroTicket: `${busA.code}-${jour}-0001`,
      ligneNom: lineA.nom, busCode: busA.code, receveurNom: receiverA.nom, serviceId: serviceA.id, receveurId: receiverA.id,
      appareilId: deviceA.id, sens: "ALLER", troncons: 3, prixUnitaireGnf: 2000, montantGnf: 6000, vendueAtClient: now,
    },
  });
  const saleAnnulee = await prisma.vente.create({
    data: {
      transporteurId: carrierA.id, clientVenteId: randomUUID(), numeroTicket: `${busA.code}-${jour}-0002`,
      ligneNom: lineA.nom, busCode: busA.code, receveurNom: receiverA.nom, serviceId: serviceA.id, receveurId: receiverA.id,
      appareilId: deviceA.id, sens: "ALLER", troncons: 1, prixUnitaireGnf: 2000, montantGnf: 2000,
      vendueAtClient: new Date(now.getTime() + 1000),
    },
  });
  await prisma.annulation.create({
    data: { transporteurId: carrierA.id, venteId: saleAnnulee.id, auteurId: receiverA.id, motif: "Test stats" },
  });

  // Transporteur B : actif, un bus actif, mais aucune vente -> doit apparaître « silencieux ».
  const carrierB = await prisma.transporteur.create({ data: { nom: `StatsB ${suffix}` } });
  await prisma.bus.create({ data: { transporteurId: carrierB.id, code: `B-${suffix}`, nom: "Bus B" } });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const loginResponse = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: platformAdmin.login, motDePasse: password, espace: "plateforme" }),
    });
    assert.equal(loginResponse.status, 200);
    const { accessToken } = await loginResponse.json();

    const day = now.toISOString().slice(0, 10);
    const statsResponse = await fetch(`${baseUrl}/transporteurs/stats?du=${day}&au=${day}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assert.equal(statsResponse.status, 200);
    const stats = await statsResponse.json();

    const rowA = stats.transporteurs.find((row) => row.id === carrierA.id);
    const rowB = stats.transporteurs.find((row) => row.id === carrierB.id);
    assert.ok(rowA, "le transporteur A doit apparaître dans l'agrégat");
    assert.ok(rowB, "le transporteur B doit apparaître dans l'agrégat");

    await context.test("transporteur actif avec ventes : tickets, recettes, bus/receveurs actifs et dernière vente non bornée par l'annulation", () => {
      // Seule la vente non annulée compte dans les tickets/recettes de la période.
      assert.equal(rowA.tickets, 1);
      assert.equal(rowA.recettesGnf, 6000);
      assert.equal(rowA.busActifs, 1);
      assert.equal(rowA.receveursActifs, 1);
      assert.equal(rowA.silencieux, false);
      // La « dernière vente », elle, n'est jamais bornée par l'annulation : c'est la vente annulée
      // (plus récente) qui doit apparaître, pour rester un vrai signal d'activité.
      assert.equal(rowA.derniereVenteAt, saleAnnulee.vendueAtClient.toISOString());
    });

    await context.test("transporteur actif sans aucune vente sur la période : silencieux", () => {
      assert.equal(rowB.tickets, 0);
      assert.equal(rowB.recettesGnf, 0);
      assert.equal(rowB.busActifs, 1);
      assert.equal(rowB.silencieux, true);
      assert.equal(rowB.derniereVenteAt, null);
    });

    await context.test("les totaux globaux couvrent au moins les transporteurs créés par ce test", () => {
      // Totaux globaux : au moins ces deux transporteurs (d'autres existent déjà en base, parfois en
      // cours de test en parallèle, donc une borne large plutôt qu'une égalité exacte).
      assert.ok(stats.global.transporteursActifs >= 2);
      assert.ok(stats.global.recettesTotalesGnf >= 6000);
      assert.ok(stats.global.ticketsVendus >= 1);
    });

    await context.test("un rôle non plateforme n'a jamais accès à cette vue consolidée", async () => {
      const receiverLogin = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ login: receiverA.login, motDePasse: password }),
      });
      const { accessToken: receiverToken } = await receiverLogin.json();
      const forbidden = await fetch(`${baseUrl}/transporteurs/stats`, { headers: { authorization: `Bearer ${receiverToken}` } });
      assert.equal(forbidden.status, 403);
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      // La connexion du receveur ci-dessus écrit désormais un événement CONNEXION (voir routes/auth.js) :
      // à nettoyer avant de supprimer le transporteur, qui le référence en RESTRICT.
      prisma.journalAudit.deleteMany({ where: { transporteurId: { in: [carrierA.id, carrierB.id] } } }),
      prisma.annulation.deleteMany({ where: { transporteurId: carrierA.id } }),
      prisma.vente.deleteMany({ where: { transporteurId: { in: [carrierA.id, carrierB.id] } } }),
      prisma.service.deleteMany({ where: { transporteurId: carrierA.id } }),
      prisma.repere.deleteMany({ where: { transporteurId: carrierA.id } }),
      prisma.ligne.deleteMany({ where: { transporteurId: carrierA.id } }),
      prisma.bus.deleteMany({ where: { transporteurId: { in: [carrierA.id, carrierB.id] } } }),
      prisma.appareil.deleteMany({ where: { transporteurId: carrierA.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrierA.id } }),
      prisma.transporteur.deleteMany({ where: { id: { in: [carrierA.id, carrierB.id] } } }),
    ]);
    await prisma.utilisateur.delete({ where: { id: platformAdmin.id } });
  }
});
