// Couvre le changement de mot de passe obligatoire à la première connexion (voir middleware/
// authenticate.js et routes/auth.js) : génération serveur à la création, blocage des autres routes
// tant que le drapeau est vrai, auto-changement qui le lève, et réinitialisation par un tiers
// (qui génère aussi un nouveau mot de passe, voir routes/utilisateurs.js) qui le relève.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("mot de passe généré à la création : bloque les autres routes jusqu'au changement volontaire", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `Mdp ${suffix}` } });
  const manager = await prisma.utilisateur.create({
    data: { transporteurId: carrier.id, login: `manager-${suffix}`, nom: "Gestionnaire", motDePasseHash: passwordHash, role: "GESTIONNAIRE" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (loginName, motDePasse) => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: loginName, motDePasse }),
    });
    return response;
  };
  const request = (path, token, method, body) => fetch(`${baseUrl}${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  let receiverId;
  try {
    const managerToken = (await (await login(manager.login, password)).json()).accessToken;

    // Création d'un receveur par la vraie route : ni identifiant ni mot de passe ne sont envoyés, le
    // serveur les génère (voir utils/generate-login.js et utils/generate-password.js), donc le
    // changement de mot de passe est imposé dès la création.
    const createResponse = await request("/utilisateurs", managerToken, "POST", {
      nom: "Receveur", role: "RECEVEUR",
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    receiverId = created.utilisateur.id;
    const receiverLogin = created.utilisateur.login;
    assert.match(receiverLogin, /^rec-[a-z]{5}\d{2}$/);
    const generatedPassword = created.utilisateur.motDePasseGenere;
    assert.equal(typeof generatedPassword, "string");
    assert.ok(generatedPassword.length >= 8);

    const firstLogin = await login(receiverLogin, generatedPassword);
    assert.equal(firstLogin.status, 200);
    const firstLoginBody = await firstLogin.json();
    assert.equal(firstLoginBody.utilisateur.doitChangerMotDePasse, true);
    const receiverToken = firstLoginBody.accessToken;

    // Tant que le drapeau est vrai, toute route protégée hors /auth/me, /auth/logout et
    // /auth/changer-mot-de-passe est bloquée, même pour une opération légitime du rôle.
    const blocked = await request("/services", receiverToken);
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).code, "MOT_DE_PASSE_A_CHANGER");

    // /auth/me reste accessible (le client doit pouvoir lire le drapeau lui-même).
    const meWhilePending = await request("/auth/me", receiverToken);
    assert.equal(meWhilePending.status, 200);
    assert.equal((await meWhilePending.json()).utilisateur.doitChangerMotDePasse, true);

    // Mauvais mot de passe actuel : refusé, le drapeau reste vrai.
    const wrongCurrent = await request("/auth/changer-mot-de-passe", receiverToken, "POST", {
      motDePasseActuel: "mauvais-mot-de-passe", nouveauMotDePasse: "nouveau-mot-de-passe",
    });
    assert.equal(wrongCurrent.status, 401);
    assert.equal((await wrongCurrent.json()).code, "MOT_DE_PASSE_ACTUEL_INVALIDE");

    // Nouveau mot de passe identique à l'actuel : refusé.
    const samePassword = await request("/auth/changer-mot-de-passe", receiverToken, "POST", {
      motDePasseActuel: generatedPassword, nouveauMotDePasse: generatedPassword,
    });
    assert.equal(samePassword.status, 400);

    // Nouveau mot de passe trop court (sous le minimum de 8) : refusé.
    const tooShort = await request("/auth/changer-mot-de-passe", receiverToken, "POST", {
      motDePasseActuel: generatedPassword, nouveauMotDePasse: "court1",
    });
    assert.equal(tooShort.status, 400);

    // Changement valide : lève le drapeau, et les autres routes redeviennent accessibles.
    const changed = await request("/auth/changer-mot-de-passe", receiverToken, "POST", {
      motDePasseActuel: generatedPassword, nouveauMotDePasse: "nouveau-mot-de-passe",
    });
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).utilisateur.doitChangerMotDePasse, false);

    const unblocked = await request("/services", receiverToken);
    assert.equal(unblocked.status, 200);

    // L'ancien mot de passe ne fonctionne plus ; le nouveau, oui, et sans drapeau cette fois.
    assert.equal((await login(receiverLogin, generatedPassword)).status, 401);
    const secondLogin = await login(receiverLogin, "nouveau-mot-de-passe");
    assert.equal(secondLogin.status, 200);
    assert.equal((await secondLogin.json()).utilisateur.doitChangerMotDePasse, false);

    // Un tiers qui réinitialise le mot de passe du receveur relève le drapeau, avec un nouveau mot
    // de passe à nouveau généré par le serveur.
    const reset = await request(`/utilisateurs/${receiverId}`, managerToken, "PATCH", { reinitialiserMotDePasse: true });
    assert.equal(reset.status, 200);
    const resetBody = await reset.json();
    const resetPassword = resetBody.utilisateur.motDePasseGenere;
    assert.equal(typeof resetPassword, "string");
    assert.notEqual(resetPassword, "nouveau-mot-de-passe");
    const afterReset = await login(receiverLogin, resetPassword);
    assert.equal((await afterReset.json()).utilisateur.doitChangerMotDePasse, true);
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

test("mot de passe généré au compte principal d'un transporteur créé par la plateforme", { skip: !integrationEnabled }, async () => {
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
  const login = (loginName, motDePasse) => fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ login: loginName, motDePasse }),
  });

  let createdCarrierId;
  try {
    const adminToken = (await (await login(platformAdmin.login, password)).json()).accessToken;
    const createResponse = await fetch(`${baseUrl}/transporteurs`, {
      method: "POST",
      headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
      body: JSON.stringify({ nom: `Nouveau ${suffix}`, nomPrincipal: "Responsable" }),
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();
    createdCarrierId = created.transporteur.id;
    const generatedPassword = created.comptePrincipal.motDePasseGenere;
    assert.equal(typeof generatedPassword, "string");
    assert.ok(generatedPassword.length >= 8);

    const ownerLogin = await login(created.comptePrincipal.login, generatedPassword);
    assert.equal(ownerLogin.status, 200);
    assert.equal((await ownerLogin.json()).utilisateur.doitChangerMotDePasse, true);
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
    await prisma.utilisateur.delete({ where: { id: platformAdmin.id } });
  }
});
