// Couvre les règles du cahier des charges "Équipe" côté chauffeur : attribution/remplacement atomique,
// bornes de dates, isolation multi-transporteurs et statuts calculés (jamais stockés).
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("chauffeurs : attribution, remplacement, dates, isolation et statuts calculés", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = "mot-de-passe-test-1234";
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `Test chauffeurs ${suffix}` } });
  const otherCarrier = await prisma.transporteur.create({ data: { nom: `Autre chauffeurs ${suffix}` } });
  const owner = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `owner-ch-${suffix}`, nom: "Responsable", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });
  const otherOwner = await prisma.utilisateur.create({
    data: { transporteurId: otherCarrier.id, login: `other-ch-${suffix}`, nom: "Autre responsable", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });
  const busA = await prisma.bus.create({ data: { transporteurId: carrier.id, code: `A-${suffix}`, nom: "Bus A" } });
  const busB = await prisma.bus.create({ data: { transporteurId: carrier.id, code: `B-${suffix}`, nom: "Bus B" } });
  const otherBus = await prisma.bus.create({ data: { transporteurId: otherCarrier.id, code: `O-${suffix}`, nom: "Bus autre" } });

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
  const call = (method, path, token, body) => fetch(`${baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const listChauffeurs = async (token, query = "") => (await (await call("GET", `/chauffeurs${query}`, token)).json());
  const findIn = (list, id) => list.chauffeurs.find((candidate) => candidate.id === id);

  try {
    const token = await login(owner);
    const otherToken = await login(otherOwner);

    // Validation : le téléphone doit respecter le format guinéen.
    const badPhone = await call("POST", "/chauffeurs", token, { nomComplet: "Chauffeur Test", telephone: "0622334455" });
    assert.equal(badPhone.status, 400);
    // Validation : une date de naissance dans le futur est refusée.
    const futureBirth = await call("POST", "/chauffeurs", token, {
      nomComplet: "Chauffeur Test", telephone: "+224 623 00 00 00", dateNaissance: "2099-01-01",
    });
    assert.equal(futureBirth.status, 400);

    const chauffeurUn = (await (await call("POST", "/chauffeurs", token, {
      nomComplet: "Chauffeur Un", telephone: "+224 623 90 41 18", adresse: "Hamdallaye, Conakry", dateNaissance: "1990-05-12", numeroPermis: "GN-12345",
    })).json()).chauffeur;
    assert.equal(chauffeurUn.statut, "SANS_BUS");
    // Matricule assigné par le serveur, jamais fourni par le client : séquentiel par transporteur.
    assert.equal(chauffeurUn.matricule, "CH-0001");
    assert.equal(chauffeurUn.adresse, "Hamdallaye, Conakry");
    assert.equal(chauffeurUn.dateNaissance, "1990-05-12");
    assert.equal(chauffeurUn.numeroPermis, "GN-12345");
    const chauffeurDeux = (await (await call("POST", "/chauffeurs", token, {
      nomComplet: "Chauffeur Deux", telephone: "+224 624 11 22 33",
    })).json()).chauffeur;
    // Adresse/date de naissance/numéro de permis facultatifs : absents ici, la fiche reste valide.
    assert.equal(chauffeurDeux.matricule, "CH-0002");
    assert.equal(chauffeurDeux.adresse, null);
    assert.equal(chauffeurDeux.dateNaissance, null);

    const compteursInitiaux = await listChauffeurs(token);
    assert.deepEqual(compteursInitiaux.compteurs, { tous: 2, enPoste: 0, sansBus: 2, inactifs: 0 });

    // Attribution à un bus libre.
    const attrib1 = await call("POST", `/chauffeurs/${chauffeurUn.id}/attribution`, token, { busId: busA.id });
    assert.equal(attrib1.status, 201);
    const apresAttrib1 = findIn(await listChauffeurs(token), chauffeurUn.id);
    assert.equal(apresAttrib1.statut, "EN_POSTE");
    assert.equal(apresAttrib1.bus.id, busA.id);

    // Conflit : bus déjà conduit → 409 avec le détail attendu, sans confirmation.
    const conflict = await call("POST", `/chauffeurs/${chauffeurDeux.id}/attribution`, token, { busId: busA.id });
    assert.equal(conflict.status, 409);
    const conflictBody = await conflict.json();
    assert.equal(conflictBody.code, "ATTRIBUTION_CONFLIT");
    assert.equal(conflictBody.details.chauffeurActuelDuBus.id, chauffeurUn.id);
    // Transaction atomique : un conflit refusé ne modifie rien.
    const inchange = await prisma.attributionChauffeur.findMany({ where: { busId: busA.id, dateFin: null } });
    assert.equal(inchange.length, 1);
    assert.equal(inchange[0].chauffeurId, chauffeurUn.id);

    // Remplacement confirmé, le jour même → l'ancienne attribution (durée nulle) est supprimée, pas clôturée.
    const replace = await call("POST", `/chauffeurs/${chauffeurDeux.id}/attribution`, token, { busId: busA.id, confirmerRemplacement: true });
    assert.equal(replace.status, 201);
    const attributionsBusA = await prisma.attributionChauffeur.findMany({ where: { busId: busA.id } });
    assert.equal(attributionsBusA.length, 1);
    assert.equal(attributionsBusA[0].chauffeurId, chauffeurDeux.id);
    const ancienneLigne = await prisma.attributionChauffeur.findFirst({ where: { busId: busA.id, chauffeurId: chauffeurUn.id } });
    assert.equal(ancienneLigne, null, "l'attribution de durée nulle doit être supprimée, pas clôturée");
    assert.equal(findIn(await listChauffeurs(token), chauffeurUn.id).statut, "SANS_BUS");

    // Chauffeur déjà sur un autre bus : le conflit porte aussi sur le chauffeur, pas seulement le bus.
    const attrib3 = await call("POST", `/chauffeurs/${chauffeurUn.id}/attribution`, token, { busId: busB.id });
    assert.equal(attrib3.status, 201);
    const conflictChauffeur = await call("POST", `/chauffeurs/${chauffeurUn.id}/attribution`, token, { busId: busA.id });
    assert.equal(conflictChauffeur.status, 409);
    assert.equal((await conflictChauffeur.json()).details.busActuelDuChauffeur.id, busB.id);

    // Date future refusée, même sans conflit (chauffeurDeux reste sur son propre bus).
    const futureDate = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const futureAttempt = await call("POST", `/chauffeurs/${chauffeurDeux.id}/attribution`, token, { busId: busA.id, dateDebut: futureDate });
    assert.equal(futureAttempt.status, 400);
    assert.equal((await futureAttempt.json()).code, "DATE_FUTURE_INVALIDE");

    // Isolation multi-transporteurs.
    const crossBus = await call("POST", `/chauffeurs/${chauffeurUn.id}/attribution`, otherToken, { busId: busB.id });
    assert.equal(crossBus.status, 404);
    const crossAssign = await call("POST", `/chauffeurs/${chauffeurDeux.id}/attribution`, token, { busId: otherBus.id });
    assert.equal(crossAssign.status, 400);

    // Retirer du bus : clôture sans remplacement, puis refus explicite d'un second retrait.
    const removeResp = await call("DELETE", `/chauffeurs/${chauffeurUn.id}/attribution`, token);
    assert.equal(removeResp.status, 204);
    const removeAgain = await call("DELETE", `/chauffeurs/${chauffeurUn.id}/attribution`, token);
    assert.equal(removeAgain.status, 409);

    // dateFin exclusive : un remplacement un jour différent clôture (sans supprimer) l'ancienne ligne.
    const chauffeurTrois = await prisma.chauffeur.create({
      data: { transporteurId: carrier.id, nomComplet: "Chauffeur Trois", telephone: "+224 625 22 33 44", matricule: "CH-TEST-3" },
    });
    const chauffeurQuatre = await prisma.chauffeur.create({
      data: { transporteurId: carrier.id, nomComplet: "Chauffeur Quatre", telephone: "+224 626 33 44 55", matricule: "CH-TEST-4" },
    });
    const ilYACinqJours = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
    const ancienneAttribution = await prisma.attributionChauffeur.create({
      data: { chauffeurId: chauffeurTrois.id, busId: busB.id, dateDebut: new Date(`${ilYACinqJours}T00:00:00.000Z`) },
    });
    const remplacementJourDifferent = await call("POST", `/chauffeurs/${chauffeurQuatre.id}/attribution`, token, {
      busId: busB.id, confirmerRemplacement: true,
    });
    assert.equal(remplacementJourDifferent.status, 201);
    const ligneTroisApres = await prisma.attributionChauffeur.findUnique({ where: { id: ancienneAttribution.id } });
    assert.notEqual(ligneTroisApres, null, "une attribution de durée non nulle doit être clôturée, pas supprimée");
    assert.equal(ligneTroisApres.dateFin.toISOString().slice(0, 10), new Date().toISOString().slice(0, 10));
    assert.equal(findIn(await listChauffeurs(token), chauffeurTrois.id).statut, "SANS_BUS");

    // Désactiver un bus clôture l'attribution en cours de son chauffeur (même jour ici → suppression).
    const deactivateBus = await call("PATCH", `/bus/${busB.id}`, token, { actif: false });
    assert.equal(deactivateBus.status, 200);
    assert.equal((await deactivateBus.json()).bus.actif, false);
    assert.equal(findIn(await listChauffeurs(token), chauffeurQuatre.id).statut, "SANS_BUS");
    const ligneQuatreApres = await prisma.attributionChauffeur.findFirst({ where: { busId: busB.id, chauffeurId: chauffeurQuatre.id } });
    assert.equal(ligneQuatreApres, null);

    // Modifier adresse/date de naissance/numéro de permis, puis les effacer explicitement (null).
    const updateFiche = await call("PATCH", `/chauffeurs/${chauffeurUn.id}`, token, {
      adresse: "Kaloum, Conakry", dateNaissance: "1988-02-20", numeroPermis: "GN-99999",
    });
    assert.equal(updateFiche.status, 200);
    const chauffeurUnApresMaj = (await updateFiche.json()).chauffeur;
    assert.equal(chauffeurUnApresMaj.adresse, "Kaloum, Conakry");
    assert.equal(chauffeurUnApresMaj.dateNaissance, "1988-02-20");
    assert.equal(chauffeurUnApresMaj.numeroPermis, "GN-99999");
    assert.equal(chauffeurUnApresMaj.matricule, "CH-0001", "le matricule ne change jamais après coup");
    const clearFiche = await call("PATCH", `/chauffeurs/${chauffeurUn.id}`, token, { dateNaissance: null });
    assert.equal((await clearFiche.json()).chauffeur.dateNaissance, null);

    // Désactiver un chauffeur clôture son attribution en cours, et un chauffeur inactif est refusé à l'attribution.
    const deactivateChauffeur = await call("PATCH", `/chauffeurs/${chauffeurDeux.id}`, token, { actif: false });
    assert.equal(deactivateChauffeur.status, 200);
    const chauffeurDeuxApres = (await deactivateChauffeur.json()).chauffeur;
    assert.equal(chauffeurDeuxApres.statut, "INACTIF");
    assert.equal(chauffeurDeuxApres.bus, null);
    assert.equal(await prisma.attributionChauffeur.findFirst({ where: { busId: busA.id, dateFin: null } }), null);
    const attributeInactif = await call("POST", `/chauffeurs/${chauffeurDeux.id}/attribution`, token, { busId: busA.id });
    assert.equal(attributeInactif.status, 400);
    assert.equal((await attributeInactif.json()).code, "CHAUFFEUR_INACTIF");

    // Statuts calculés agrégés : tous=4, 1 inactif (Deux), 3 sans bus (Un, Trois, Quatre), 0 en poste.
    const compteursFinaux = await listChauffeurs(token);
    assert.deepEqual(compteursFinaux.compteurs, { tous: 4, enPoste: 0, sansBus: 3, inactifs: 1 });
    const filtreInactifs = await listChauffeurs(token, "?statut=inactifs");
    assert.equal(filtreInactifs.chauffeurs.length, 1);
    assert.equal(filtreInactifs.chauffeurs[0].id, chauffeurDeux.id);
    const filtreRecherche = await listChauffeurs(token, "?recherche=Trois");
    assert.equal(filtreRecherche.chauffeurs.length, 1);
    assert.equal(filtreRecherche.chauffeurs[0].id, chauffeurTrois.id);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    const tenantIds = [carrier.id, otherCarrier.id];
    await prisma.$transaction([
      prisma.journalAudit.deleteMany({ where: { transporteurId: { in: tenantIds } } }),
      prisma.attributionChauffeur.deleteMany({ where: { bus: { transporteurId: { in: tenantIds } } } }),
      prisma.chauffeur.deleteMany({ where: { transporteurId: { in: tenantIds } } }),
      prisma.bus.deleteMany({ where: { transporteurId: { in: tenantIds } } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: { in: tenantIds } } }),
      prisma.transporteur.deleteMany({ where: { id: { in: tenantIds } } }),
    ]);
  }
});
