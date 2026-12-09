// Couvre la clôture de trajet (comptage, écart) et la clôture de journée (figée, cohérence,
// cloisonnement) — scénarios de la section QUALITÉ non couverts par integration.test.js.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

async function cleanupCarrier(transporteurId) {
  await prisma.$transaction([
    prisma.annulation.deleteMany({ where: { transporteurId } }),
    prisma.vente.deleteMany({ where: { transporteurId } }),
    prisma.journalAudit.deleteMany({ where: { transporteurId } }),
    prisma.jetonRefresh.deleteMany({ where: { transporteurId } }),
    prisma.rapportJournalier.deleteMany({ where: { transporteurId } }),
    prisma.service.deleteMany({ where: { transporteurId } }),
    prisma.repere.deleteMany({ where: { transporteurId } }),
    prisma.ligne.deleteMany({ where: { transporteurId } }),
    prisma.bus.deleteMany({ where: { transporteurId } }),
    prisma.appareil.deleteMany({ where: { transporteurId } }),
    prisma.tarifTransporteur.deleteMany({ where: { transporteurId } }),
    prisma.utilisateur.deleteMany({ where: { transporteurId } }),
    prisma.transporteur.delete({ where: { id: transporteurId } }),
  ]);
}

async function createCarrierFixture(suffix, passwordHash) {
  const carrier = await prisma.transporteur.create({ data: { nom: `Cloture ${suffix}` } });
  const owner = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `owner-${suffix}`, nom: "Transporteur", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });
  const receiver = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `receveur-${suffix}`, nom: "Receveur", motDePasseHash: passwordHash, role: "RECEVEUR" },
  });
  const bus = await prisma.bus.create({ data: { transporteurId: carrier.id, code: `B-${suffix}`, nom: "Bus" } });
  const line = await prisma.ligne.create({
    data: {
      transporteurId: carrier.id,
      nom: `Ligne ${suffix}`,
      reperes: { create: [
        { transporteurId: carrier.id, nom: "Départ", position: 0 },
        { transporteurId: carrier.id, nom: "Arrivée", position: 3 },
      ] },
    },
    include: { reperes: true },
  });
  const device = await prisma.appareil.create({
    data: { transporteurId: carrier.id, prefixeTicket: `T${suffix.slice(0, 4)}`, nom: "Appareil", receveurId: receiver.id },
  });
  await prisma.tarifTransporteur.create({ data: { transporteurId: carrier.id, montantGnf: 2000, dateEffet: new Date(0) } });
  return { carrier, owner, receiver, bus, line, device };
}

// Trajet créé directement via Prisma (l'ouverture par l'API est déjà couverte ailleurs) avec un jeu de
// ventes donné, pour isoler les tests sur la seule logique de clôture.
async function createServiceWithSales(fixture, { debutAt, ventes }) {
  const { carrier, receiver, bus, line, device } = fixture;
  const service = await prisma.service.create({
    data: {
      transporteurId: carrier.id,
      receveurId: receiver.id,
      busId: bus.id,
      ligneId: line.id,
      appareilId: device.id,
      sens: "ALLER",
      debutAt,
      ligneNomSnapshot: line.nom,
      busCodeSnapshot: bus.code,
      reperesSnapshot: line.reperes.map(({ id, nom, position }) => ({ id, nom, position })),
      tarifUnitaireGnfSnapshot: 2000,
    },
  });
  const jour = debutAt.toISOString().slice(0, 10).replace(/-/g, "");
  let compteur = 1;
  for (const { troncons, montantGnf } of ventes) {
    await prisma.vente.create({
      data: {
        transporteurId: carrier.id,
        clientVenteId: randomUUID(),
        numeroTicket: `${bus.code}-${jour}-${String(compteur).padStart(4, "0")}`,
        ligneNom: line.nom,
        busCode: bus.code,
        receveurNom: receiver.nom,
        serviceId: service.id,
        receveurId: receiver.id,
        appareilId: device.id,
        sens: "ALLER",
        troncons,
        prixUnitaireGnf: 2000,
        montantGnf,
        vendueAtClient: debutAt,
      },
    });
    compteur += 1;
  }
  return service;
}

function makeRequest(baseUrl) {
  return (path, token, method, body) => fetch(`${baseUrl}${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function login(baseUrl, account, password) {
  const response = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ login: account.login, motDePasse: password }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).accessToken;
}

test("clôture d'un trajet : total recalculé, écart, double clôture, vente refusée après clôture", { skip: !integrationEnabled }, async (context) => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const fixture = await createCarrierFixture(suffix, passwordHash);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const request = makeRequest(baseUrl);
  try {
    const receiverToken = await login(baseUrl, fixture.receiver, password);
    const service = await createServiceWithSales(fixture, {
      debutAt: new Date(Date.now() - 60_000),
      ventes: [{ troncons: 1, montantGnf: 2000 }, { troncons: 1, montantGnf: 2000 }, { troncons: 3, montantGnf: 6000 }],
    });

    await context.test("le compte de clôture recalcule le total attendu et regroupe par prix", async () => {
      const compte = await request(`/services/${service.id}/compte-cloture`, receiverToken);
      assert.equal(compte.status, 200);
      const compteData = await compte.json();
      assert.equal(compteData.totalAttenduGnf, 10000);
      assert.deepEqual(
        [...compteData.ticketsParPrix].sort((a, b) => a.montantGnf - b.montantGnf),
        [{ montantGnf: 2000, tickets: 2, sousTotalGnf: 4000 }, { montantGnf: 6000, tickets: 1, sousTotalGnf: 6000 }],
      );
    });

    await context.test("une réimpression ne crée jamais de nouvelle vente : son compteur n'entre pas dans le compte", async () => {
      // Une réimpression (DUPLICATA) ne crée jamais de nouvelle vente : son compteur n'entre donc jamais
      // dans le compte de clôture.
      const uneVente = await prisma.vente.findFirst({ where: { serviceId: service.id } });
      await prisma.vente.update({ where: { id: uneVente.id }, data: { duplicataCount: 3 } });
      const compteApresReimpression = await request(`/services/${service.id}/compte-cloture`, receiverToken);
      const compteApresReimpressionData = await compteApresReimpression.json();
      assert.equal(compteApresReimpressionData.totalAttenduGnf, 10000);
      assert.equal(compteApresReimpressionData.ticketsParPrix.reduce((total, ligne) => total + ligne.tickets, 0), 3);
    });

    await context.test("écart négatif (manque de caisse) à la clôture du trajet", async () => {
      // Écart négatif (manque de caisse) : totaux du trajet = somme des tickets, écart = comptées - attendu.
      const closeShort = await request(`/services/${service.id}/cloture`, receiverToken, "POST", { especesCompteesGnf: 9000 });
      assert.equal(closeShort.status, 200);
      const closeShortData = await closeShort.json();
      assert.equal(closeShortData.ecartGnf, -1000);
      assert.equal(closeShortData.service.statut, "CLOTURE");
    });

    await context.test("un double appui sur la clôture du trajet est refusé, pas rejoué", async () => {
      // Double appui (ou reprise après coupure réseau juste après une clôture réussie) : refusé, pas rejoué.
      const secondClose = await request(`/services/${service.id}/cloture`, receiverToken, "POST", { especesCompteesGnf: 9000 });
      assert.equal(secondClose.status, 409);
      assert.equal((await secondClose.json()).code, "TRAJET_DEJA_CLOTURE");
    });

    await context.test("une vente est refusée après clôture, et les totaux figés restent inchangés", async () => {
      // Vente impossible après clôture.
      const now = new Date();
      const jour = now.toISOString().slice(0, 10).replace(/-/g, "");
      const refusedSale = await request("/sync/ventes", receiverToken, "POST", {
        ventes: [{
          clientVenteId: randomUUID(),
          numeroTicket: `${fixture.bus.code}-${jour}-0099`,
          serviceId: service.id,
          appareilId: fixture.device.id,
          troncons: 1,
          prixUnitaireGnf: 2000,
          montantGnf: 2000,
          vendueAtClient: now.toISOString(),
        }],
      });
      assert.equal(refusedSale.status, 200);
      assert.equal((await refusedSale.json()).ventes[0].statut, "REFUSEE");

      const persisted = await prisma.service.findUnique({ where: { id: service.id } });
      assert.equal(persisted.totalAttenduGnf, 10000);
      assert.equal(persisted.especesCompteesGnf, 9000);
      assert.equal(persisted.ecartGnf, -1000);
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await cleanupCarrier(fixture.carrier.id);
  }
});

test("clôture de journée : regroupement par jour, cheval sur minuit, anomalie, cloisonnement", { skip: !integrationEnabled }, async (context) => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const fixtureA = await createCarrierFixture(`${suffix}a`, passwordHash);
  const fixtureB = await createCarrierFixture(`${suffix}b`, passwordHash);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const request = makeRequest(baseUrl);

  // Partagé entre plusieurs sous-tests ci-dessous (produit par l'un, relu par d'autres) : déclaré ici
  // pour rester visible d'un sous-test à l'autre malgré leur portée de fonction.
  let rapport;

  try {
    const receiverToken = await login(baseUrl, fixtureA.receiver, password);
    const ownerToken = await login(baseUrl, fixtureA.owner, password);
    const otherOwnerToken = await login(baseUrl, fixtureB.owner, password);

    await context.test("sans aucun trajet clôturé, la journée ne peut pas être clôturée", async () => {
      const etatVide = await request("/journees/etat", receiverToken);
      assert.equal((await etatVide.json()).code, "AUCUN_TRAJET_CLOTURE");
    });

    await context.test("un trajet ouvert bloque la clôture de journée, même avec un trajet déjà clôturé", async () => {
      const serviceClosed = await createServiceWithSales(fixtureA, {
        debutAt: new Date(Date.now() - 3_600_000),
        ventes: [{ troncons: 1, montantGnf: 2000 }],
      });
      await request(`/services/${serviceClosed.id}/cloture`, receiverToken, "POST", { especesCompteesGnf: 2000 });

      // Un trajet ouvert bloque la clôture de journée même s'il existe déjà un trajet clôturé.
      const serviceOpen = await createServiceWithSales(fixtureA, { debutAt: new Date(), ventes: [] });
      const etatOuvert = await request("/journees/etat", receiverToken);
      assert.equal((await etatOuvert.json()).code, "TRAJET_OUVERT");
      await request(`/services/${serviceOpen.id}/cloture`, receiverToken, "POST", { especesCompteesGnf: 0 });
    });

    await context.test("la clôture de journée produit un rapport regroupant tous les trajets du jour, non rejouable", async () => {
      const etatPret = await request("/journees/etat", receiverToken);
      const etatPretData = await etatPret.json();
      assert.equal(etatPretData.peutCloturer, true);
      assert.equal(etatPretData.trajetsEligibles, 2);

      // Rapport = somme des trajets du jour, instantané figé identique au recalcul (aucune anomalie ici).
      const cloture = await request("/journees/cloture", receiverToken, "POST", {});
      assert.equal(cloture.status, 201);
      rapport = (await cloture.json()).rapport;
      assert.equal(rapport.nombreTrajets, 2);
      assert.equal(rapport.totalAttenduGnf, 2000);
      assert.equal(rapport.totalEspecesCompteesGnf, 2000);
      assert.equal(rapport.totalEcartGnf, 0);
      assert.equal(rapport.totalTickets, 1);

      // Double appui sur « Clôturer la journée » : la journée vient d'être reportée, plus rien à reporter.
      const clotureRejouee = await request("/journees/cloture", receiverToken, "POST", {});
      assert.equal(clotureRejouee.status, 409);
      assert.equal((await clotureRejouee.json()).code, "AUCUN_TRAJET_CLOTURE");
    });

    await context.test("cloisonnement entre transporteurs sur le détail d'une journée clôturée", async () => {
      // Cloisonnement entre transporteurs : jamais visible depuis un autre transporteur.
      const foreignDetail = await request(`/journees/${rapport.id}`, otherOwnerToken);
      assert.equal(foreignDetail.status, 404);
      const ownDetail = await request(`/journees/${rapport.id}`, ownerToken);
      assert.equal(ownDetail.status, 200);
    });

    await context.test("le tableau de bord transporteur et le rapport journalier coïncident sur les recettes", async () => {
      // Cohérence avec l'espace transporteur : les recettes du tableau de bord (/rapports, déjà
      // existant) et le total attendu du rapport journalier viennent tous deux de la même somme de
      // ventes actives — ils doivent donc coïncider pour ce receveur sur cette journée.
      const today = new Date().toISOString().slice(0, 10);
      const dashboard = await request(`/rapports?du=${today}&au=${today}`, ownerToken);
      const dashboardData = await dashboard.json();
      const receiverRow = dashboardData.parReceveur.find((row) => row.cle === fixtureA.receiver.nom);
      assert.ok(receiverRow);
      assert.equal(receiverRow.recettesGnf, rapport.totalAttenduGnf);
    });

    await context.test("un trajet à cheval sur minuit est compté dans la journée de son heure de début", async () => {
      const veille = new Date(Date.UTC(2026, 0, 1, 23, 40, 0));
      const chevalMinuit = await createServiceWithSales(fixtureA, { debutAt: veille, ventes: [{ troncons: 1, montantGnf: 2000 }] });
      await prisma.service.update({ where: { id: chevalMinuit.id }, data: { finAt: new Date(Date.UTC(2026, 0, 2, 0, 15, 0)) } });
      await request(`/services/${chevalMinuit.id}/cloture`, receiverToken, "POST", { especesCompteesGnf: 2000 });
      const etatVeille = await request("/journees/etat", receiverToken);
      assert.equal((await etatVeille.json()).dateJour, "2026-01-01");
      const clotureVeille = await request("/journees/cloture", receiverToken, "POST", {});
      const rapportVeille = (await clotureVeille.json()).rapport;
      assert.equal(rapportVeille.dateJour, "2026-01-01");
    });

    await context.test("une vente annulée après la clôture d'un trajet bloque la clôture de journée (anomalie)", async () => {
      // Anomalie : une vente d'un trajet déjà clôturé est annulée avant que la journée ne soit clôturée —
      // le recalcul ne correspond plus au total figé à la clôture du trajet : la clôture de journée doit
      // bloquer et laisser une trace, sans rattacher ce trajet à aucun rapport.
      const serviceAnomalie = await createServiceWithSales(fixtureA, {
        debutAt: new Date(Date.UTC(2026, 0, 3, 10, 0, 0)),
        ventes: [{ troncons: 1, montantGnf: 2000 }],
      });
      await request(`/services/${serviceAnomalie.id}/cloture`, receiverToken, "POST", { especesCompteesGnf: 2000 });
      const venteAnomalie = await prisma.vente.findFirst({ where: { serviceId: serviceAnomalie.id } });
      await prisma.annulation.create({
        data: { transporteurId: fixtureA.carrier.id, venteId: venteAnomalie.id, auteurId: fixtureA.owner.id, motif: "Test anomalie" },
      });

      const clotureAnomalie = await request("/journees/cloture", receiverToken, "POST", {});
      assert.equal(clotureAnomalie.status, 422);
      assert.equal((await clotureAnomalie.json()).code, "ANOMALIE_RAPPORT");
      const audit = await prisma.journalAudit.findFirst({ where: { transporteurId: fixtureA.carrier.id, action: "RAPPORT_ANOMALIE" } });
      assert.ok(audit);
      const stillUnreported = await prisma.service.findUnique({ where: { id: serviceAnomalie.id } });
      assert.equal(stillUnreported.rapportJournalierId, null);
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await cleanupCarrier(fixtureA.carrier.id);
    await cleanupCarrier(fixtureB.carrier.id);
  }
});
