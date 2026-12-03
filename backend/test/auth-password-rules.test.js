// Complète auth-password-change.test.js (déjà dédié au drapeau doitChangerMotDePasse) avec deux
// règles de sécurité supplémentaires du cahier des charges, section 3 :
// - un mot de passe choisi par une personne (POST /auth/changer-mot-de-passe, seule route où elle le
//   choisit elle-même) ne peut être trivial ni identique à son identifiant ;
// - changer ou réinitialiser un mot de passe révoque toutes les sessions ouvertes du compte.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("un mot de passe trivial ou identique à l'identifiant est refusé au changement", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const loginName = `regles-${suffix}`;

  const carrier = await prisma.transporteur.create({ data: { nom: `Regles ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: loginName, nom: "Compte testé", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const loginResponse = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: loginName, motDePasse: password }),
    });
    assert.equal(loginResponse.status, 200);
    const { accessToken } = await loginResponse.json();
    const changer = (nouveauMotDePasse) => fetch(`${baseUrl}/auth/changer-mot-de-passe`, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ motDePasseActuel: password, nouveauMotDePasse }),
    });

    // Identique à l'identifiant (insensible à la casse).
    const sameAsLogin = await changer(loginName.toUpperCase());
    assert.equal(sameAsLogin.status, 400);
    assert.equal((await sameAsLogin.json()).code, "MOT_DE_PASSE_TROP_FAIBLE");

    // Mot de passe trivial de la liste.
    const trivial = await changer("12345678");
    assert.equal(trivial.status, 400);
    assert.equal((await trivial.json()).code, "MOT_DE_PASSE_TROP_FAIBLE");

    // Un mot de passe correct, lui, est accepté.
    const accepted = await changer("un-mot-de-passe-correct");
    assert.equal(accepted.status, 200);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.journalAudit.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("changer son mot de passe révoque toutes les sessions ouvertes du compte", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const loginName = `sessions-${suffix}`;

  const carrier = await prisma.transporteur.create({ data: { nom: `Sessions ${suffix}` } });
  await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: loginName, nom: "Compte testé", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async () => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: loginName, motDePasse: password }),
    });
    assert.equal(response.status, 200);
    return {
      accessToken: (await response.json()).accessToken,
      cookie: (response.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0],
    };
  };

  try {
    // Deux sessions distinctes (ex. téléphone et ordinateur) pour le même compte.
    const sessionA = await login();
    const sessionB = await login();

    const changed = await fetch(`${baseUrl}/auth/changer-mot-de-passe`, {
      method: "POST",
      headers: { authorization: `Bearer ${sessionA.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ motDePasseActuel: password, nouveauMotDePasse: "un-nouveau-mot-de-passe" }),
    });
    assert.equal(changed.status, 200);

    // Les deux jetons de renouvellement (y compris celui de la session qui vient de changer le mot
    // de passe) sont révoqués : plus aucun renouvellement n'est possible avec l'ancien mot de passe.
    const refreshA = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: sessionA.cookie } });
    assert.equal(refreshA.status, 401);
    assert.equal((await refreshA.json()).code, "REFRESH_INVALIDE");
    const refreshB = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: sessionB.cookie } });
    assert.equal(refreshB.status, 401);
    assert.equal((await refreshB.json()).code, "REFRESH_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.journalAudit.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("la réinitialisation d'un mot de passe par un tiers révoque les sessions existantes du compte", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `ResetSessions ${suffix}` } });
  const manager = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `manager-${suffix}`, nom: "Gestionnaire", motDePasseHash: passwordHash, role: "GESTIONNAIRE" },
  });
  const receiver = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `receveur-${suffix}`, nom: "Receveur", motDePasseHash: passwordHash, role: "RECEVEUR" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (loginName) => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: loginName, motDePasse: password }),
    });
    assert.equal(response.status, 200);
    return {
      accessToken: (await response.json()).accessToken,
      cookie: (response.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0],
    };
  };

  try {
    const managerSession = await login(manager.login);
    const receiverSession = await login(receiver.login);

    const reset = await fetch(`${baseUrl}/utilisateurs/${receiver.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${managerSession.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ reinitialiserMotDePasse: true }),
    });
    assert.equal(reset.status, 200);

    const refreshAfterReset = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: receiverSession.cookie } });
    assert.equal(refreshAfterReset.status, 401);
    assert.equal((await refreshAfterReset.json()).code, "REFRESH_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.journalAudit.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("la réinitialisation du compte principal d'un transporteur révoque ses sessions existantes", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const platformAdmin = await prisma.utilisateur.create({
    data: { login: `admin-${suffix}`, nom: "Admin plateforme", motDePasseHash: passwordHash, role: "ADMIN_PLATEFORME" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (loginName, motDePasse = password) => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: loginName, motDePasse }),
    });
    assert.equal(response.status, 200);
    return {
      accessToken: (await response.json()).accessToken,
      cookie: (response.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0],
    };
  };

  let createdCarrierId;
  try {
    const adminSession = await login(platformAdmin.login);
    const createResponse = await fetch(`${baseUrl}/transporteurs`, {
      method: "POST",
      headers: { authorization: `Bearer ${adminSession.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ nom: `Nouveau ${suffix}`, loginPrincipal: `nouveau-${suffix}`, nomPrincipal: "Responsable" }),
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    createdCarrierId = created.transporteur.id;
    // Le mot de passe du compte principal est généré par le serveur à la création, jamais le mot de
    // passe de l'admin plateforme qui a déclenché la création.
    const ownerSession = await login(`nouveau-${suffix}`, created.comptePrincipal.motDePasseGenere);

    const reset = await fetch(`${baseUrl}/transporteurs/${createdCarrierId}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${adminSession.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ reinitialiserMotDePasse: true }),
    });
    assert.equal(reset.status, 200);

    const refreshAfterReset = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: ownerSession.cookie } });
    assert.equal(refreshAfterReset.status, 401);
    assert.equal((await refreshAfterReset.json()).code, "REFRESH_INVALIDE");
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
    await prisma.jetonRefresh.deleteMany({ where: { utilisateurId: platformAdmin.id } });
    await prisma.utilisateur.delete({ where: { id: platformAdmin.id } });
  }
});
