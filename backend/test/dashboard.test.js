// Couvre le tableau de bord transporteur (GET /dashboard) : somme des recettes, réimpressions exclues,
// variation à la même heure, jours sans vente à 0, libellés d'écart, et l'état vide d'un transporteur
// sans aucune donnée.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("dashboard : agrégats du jour, variation, écarts et état vide", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = "mot-de-passe-test-1234";
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `Test dashboard ${suffix}` } });
  const emptyCarrier = await prisma.transporteur.create({ data: { nom: `Test dashboard vide ${suffix}` } });
  const owner = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `owner-db-${suffix}`, nom: "Responsable", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });
  const emptyOwner = await prisma.utilisateur.create({
    data: { transporteurId: emptyCarrier.id, login: `owner-db-vide-${suffix}`, nom: "Responsable vide", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });
  const receiver = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `receveur-db-${suffix}`, nom: "Receveur dashboard", motDePasseHash: passwordHash, role: "RECEVEUR" },
  });
  const bus = await prisma.bus.create({ data: { transporteurId: carrier.id, code: `D-${suffix}`, nom: "Bus dashboard" } });
  const line = await prisma.ligne.create({
    data: {
      transporteurId: carrier.id,
      nom: `Ligne dashboard ${suffix}`,
      reperes: { create: [{ transporteurId: carrier.id, nom: "Départ", position: 0 }, { transporteurId: carrier.id, nom: "Arrivée", position: 1 }] },
    },
  });
  const device = await prisma.appareil.create({
    data: { transporteurId: carrier.id, prefixeTicket: `DB${suffix.slice(0, 4)}`, nom: "Appareil dashboard", receveurId: receiver.id },
  });
  const service = await prisma.service.create({
    data: {
      transporteurId: carrier.id, receveurId: receiver.id, busId: bus.id, ligneId: line.id, appareilId: device.id,
      sens: "ALLER", ligneNomSnapshot: line.nom, busCodeSnapshot: bus.code, reperesSnapshot: [], tarifUnitaireGnfSnapshot: 2000,
    },
  });

  const now = new Date();
  const venteAujourdHui = await prisma.vente.create({
    data: {
      transporteurId: carrier.id, clientVenteId: randomUUID(), numeroTicket: `${bus.code}-${now.toISOString().slice(0, 10).replace(/-/g, "")}-0001`,
      ligneNom: line.nom, busCode: bus.code, receveurNom: receiver.nom, serviceId: service.id, receveurId: receiver.id, appareilId: device.id,
      sens: "ALLER", troncons: 3, prixUnitaireGnf: 2000, montantGnf: 6000, vendueAtClient: now, recueAtServeur: now,
      duplicataCount: 2, // une réimpression ne doit jamais compter une seconde fois dans les totaux.
    },
  });
  const hierMemeHeureMoinsUneSeconde = new Date(now.getTime() - 24 * 60 * 60 * 1000 - 1000);
  await prisma.vente.create({
    data: {
      transporteurId: carrier.id, clientVenteId: randomUUID(), numeroTicket: `${bus.code}-${hierMemeHeureMoinsUneSeconde.toISOString().slice(0, 10).replace(/-/g, "")}-0002`,
      ligneNom: line.nom, busCode: bus.code, receveurNom: receiver.nom, serviceId: service.id, receveurId: receiver.id, appareilId: device.id,
      sens: "ALLER", troncons: 2, prixUnitaireGnf: 2000, montantGnf: 4000, vendueAtClient: hierMemeHeureMoinsUneSeconde, recueAtServeur: hierMemeHeureMoinsUneSeconde,
    },
  });

  const serviceClotureNormale = await prisma.service.create({
    data: {
      transporteurId: carrier.id, receveurId: receiver.id, busId: bus.id, ligneId: line.id,
      sens: "ALLER", ligneNomSnapshot: line.nom, busCodeSnapshot: bus.code, reperesSnapshot: [], statut: "CLOTURE",
      finAt: now, totalAttenduGnf: 10000, especesCompteesGnf: 10000, ecartGnf: 0,
    },
  });
  const serviceEcartNegatif = await prisma.service.create({
    data: {
      transporteurId: carrier.id, receveurId: receiver.id, busId: bus.id, ligneId: line.id,
      sens: "RETOUR", ligneNomSnapshot: line.nom, busCodeSnapshot: bus.code, reperesSnapshot: [], statut: "CLOTURE",
      finAt: now, totalAttenduGnf: 10000, especesCompteesGnf: 6000, ecartGnf: -4000,
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (account) => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: account.login, motDePasse: password }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).accessToken;
  };

  try {
    await login(receiver); // alimente l'événement « Receveur connecté » de l'activité récente.
    const ownerToken = await login(owner);
    const emptyToken = await login(emptyOwner);

    const dashboardResponse = await fetch(`${baseUrl}/dashboard?periode=7`, { headers: { authorization: `Bearer ${ownerToken}` } });
    assert.equal(dashboardResponse.status, 200);
    const dashboard = await dashboardResponse.json();

    // Recettes du jour = somme des lignes du donut, et égale au dernier point de la courbe.
    const recettesDonut = dashboard.repartitionRecettes.reduce((somme, ligne) => somme + ligne.recettesGnf, 0);
    assert.equal(dashboard.kpis.recettesDuJourGnf, 6000);
    assert.equal(recettesDonut, 6000);
    assert.equal(dashboard.evolutionRecettes.at(-1).recettesGnf, 6000);
    assert.equal(dashboard.repartitionRecettes.reduce((somme, ligne) => somme + ligne.pourcentage, 0), 100);

    // Réimpressions exclues : la vente dupliquée (duplicataCount=2) ne compte qu'une fois.
    assert.equal(dashboard.kpis.ticketsVendusDuJour, 1);
    assert.equal(dashboard.kpis.prixMoyenGnf, 6000);

    // Variation à la même heure : 6000 aujourd'hui vs 4000 hier à la même heure → +50 %.
    assert.equal(dashboard.kpis.recettesVariationPct, 50);

    // Jours calculés : 7 jours, hier non nul (vente à J-1), les 5 autres jours à 0.
    assert.equal(dashboard.evolutionRecettes.length, 7);
    assert.equal(dashboard.evolutionRecettes.at(-2).recettesGnf, 4000);
    const joursAZero = dashboard.evolutionRecettes.slice(0, 5).filter((jour) => jour.recettesGnf === 0);
    assert.equal(joursAZero.length, 5);

    // Libellés d'écart : positif/nul → trajet clôturé, négatif → écart constaté.
    const evenementNormal = dashboard.activiteRecente.find((evenement) => evenement.type === "TRAJET_CLOTURE" && evenement.ecartGnf === 0);
    assert.ok(evenementNormal, "un écart nul doit produire un événement TRAJET_CLOTURE");
    const evenementAnomalie = dashboard.activiteRecente.find((evenement) => evenement.type === "ECART_CONSTATE");
    assert.ok(evenementAnomalie);
    assert.equal(evenementAnomalie.ecartGnf, -4000);
    const connexion = dashboard.activiteRecente.find((evenement) => evenement.type === "RECEVEUR_CONNECTE");
    assert.ok(connexion, "la connexion du receveur doit apparaître dans l'activité récente");
    assert.equal(connexion.receveur, receiver.nom);

    // Dernière synchro = réception la plus récente d'une vente de ce transporteur.
    assert.equal(dashboard.derniereSynchroAt, now.toISOString());

    // Top bus du jour.
    assert.equal(dashboard.topBus[0].code, bus.code);
    assert.equal(dashboard.topBus[0].recettesGnf, 6000);
    assert.equal(dashboard.topBus[0].tickets, 1);

    // Période invalide refusée.
    const invalidPeriode = await fetch(`${baseUrl}/dashboard?periode=15`, { headers: { authorization: `Bearer ${ownerToken}` } });
    assert.equal(invalidPeriode.status, 400);

    // Transporteur sans aucune donnée : état vide propre, aucune exception.
    const emptyResponse = await fetch(`${baseUrl}/dashboard`, { headers: { authorization: `Bearer ${emptyToken}` } });
    assert.equal(emptyResponse.status, 200);
    const empty = await emptyResponse.json();
    assert.equal(empty.kpis.recettesDuJourGnf, 0);
    assert.equal(empty.kpis.recettesVariationPct, null);
    assert.equal(empty.kpis.busActifs, 0);
    assert.equal(empty.kpis.totalBus, 0);
    assert.equal(empty.kpis.receveursEnService, 0);
    assert.equal(empty.derniereSynchroAt, null);
    assert.deepEqual(empty.topBus, []);
    assert.deepEqual(empty.repartitionRecettes, []);
    assert.deepEqual(empty.activiteRecente, []);
    assert.equal(empty.evolutionRecettes.length, 7);
    assert.ok(empty.evolutionRecettes.every((jour) => jour.recettesGnf === 0));
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    const tenantIds = [carrier.id, emptyCarrier.id];
    await prisma.$transaction([
      prisma.journalAudit.deleteMany({ where: { transporteurId: { in: tenantIds } } }),
      prisma.vente.deleteMany({ where: { transporteurId: tenantIds[0] } }),
      prisma.service.deleteMany({ where: { transporteurId: tenantIds[0] } }),
      prisma.appareil.deleteMany({ where: { transporteurId: tenantIds[0] } }),
      prisma.repere.deleteMany({ where: { transporteurId: tenantIds[0] } }),
      prisma.ligne.deleteMany({ where: { transporteurId: tenantIds[0] } }),
      prisma.bus.deleteMany({ where: { transporteurId: tenantIds[0] } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: { in: tenantIds } } }),
      prisma.transporteur.deleteMany({ where: { id: { in: tenantIds } } }),
    ]);
  }
});
