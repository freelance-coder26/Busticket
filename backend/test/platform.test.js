// Couvre l'espace plateforme (création/gestion des transporteurs, réservée à ADMIN_PLATEFORME),
// jamais exercé par la vraie route ailleurs (les autres tests créent leurs transporteurs directement
// via Prisma), ainsi que le cloisonnement du journal d'audit entre transporteurs.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("espace plateforme : création de transporteur, droits et cloisonnement du journal d'audit", { skip: !integrationEnabled }, async () => {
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
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  let createdCarrierId;
  try {
    const adminToken = await login(platformAdmin);
    const ownerToken = await login(existingOwner);

    // Un compte transporteur ordinaire n'a pas accès à l'espace plateforme.
    const forbiddenList = await request("/transporteurs", ownerToken);
    assert.equal(forbiddenList.status, 403);
    const forbiddenCreate = await request("/transporteurs", ownerToken, "POST", {
      nom: "Tentative", loginPrincipal: `x-${suffix}`, nomPrincipal: "X", motDePassePrincipal: "mot-de-passe-12",
    });
    assert.equal(forbiddenCreate.status, 403);

    // Création d'un nouveau transporteur et de son compte principal, par la vraie route.
    const createResponse = await request("/transporteurs", adminToken, "POST", {
      nom: `Nouveau ${suffix}`,
      loginPrincipal: `nouveau-${suffix}`,
      nomPrincipal: "Responsable",
      motDePassePrincipal: password,
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    createdCarrierId = created.transporteur.id;
    assert.equal(created.transporteur.nom, `Nouveau ${suffix}`);
    assert.equal(created.comptePrincipal.role, "TRANSPORTEUR");

    // Le compte principal créé peut se connecter immédiatement avec le mot de passe fourni.
    const newOwner = await prisma.utilisateur.findUnique({ where: { id: created.comptePrincipal.id } });
    const newOwnerToken = await login(newOwner);
    const meResponse = await request("/auth/me", newOwnerToken);
    assert.equal((await meResponse.json()).utilisateur.transporteurId, createdCarrierId);

    // La création est journalisée, rattachée au nouveau transporteur créé.
    const auditOfNewCarrier = await prisma.journalAudit.findFirst({
      where: { transporteurId: createdCarrierId, action: "TRANSPORTEUR_CREE" },
    });
    assert.ok(auditOfNewCarrier);

    // Désactivation : la réponse reflète le changement, et un identifiant inconnu reste un 404 propre.
    const deactivate = await request(`/transporteurs/${createdCarrierId}`, adminToken, "PATCH", { actif: false });
    assert.equal(deactivate.status, 200);
    assert.equal((await deactivate.json()).transporteur.actif, false);
    const unknownId = "00000000-0000-4000-8000-000000000000";
    const notFound = await request(`/transporteurs/${unknownId}`, adminToken, "PATCH", { actif: true });
    assert.equal(notFound.status, 404);

    // Un compte du transporteur désactivé perd l'accès dès son prochain appel authentifié (voir
    // middleware/authenticate.js, qui revérifie Transporteur.actif à chaque requête).
    const afterDeactivation = await request("/auth/me", newOwnerToken);
    assert.equal(afterDeactivation.status, 401);
    assert.equal((await afterDeactivation.json()).code, "COMPTE_INACTIF");

    // Cloisonnement du journal d'audit : le transporteur existant ne voit jamais les événements du nouveau.
    const existingCarrierAudit = await request("/journal-audit", ownerToken);
    const existingEvents = (await existingCarrierAudit.json()).evenements;
    assert.ok(!existingEvents.some((event) => event.action === "TRANSPORTEUR_CREE"));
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
