// Gestion de session en libre-service (GET /auth/sessions, DELETE /auth/sessions/:id) : un utilisateur
// doit voir toutes ses connexions actives et pouvoir en révoquer une précise, sans jamais pouvoir
// toucher à celle d'un autre utilisateur.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("liste les sessions actives (une par appareil) et identifie correctement la session courante", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const carrier = await prisma.transporteur.create({ data: { nom: `Sessions ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id, login: `sessions-${suffix}`, nom: "Utilisateur test",
      motDePasseHash: passwordHash, role: "TRANSPORTEUR",
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  async function login(userAgent) {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": userAgent },
      body: JSON.stringify({ login: user.login, motDePasse: password }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    const cookie = (response.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0];
    return { accessToken: body.accessToken, cookie };
  }

  try {
    const deviceA = await login("AppareilA/1.0");
    const deviceB = await login("AppareilB/1.0");

    const listAsB = await fetch(`${baseUrl}/auth/sessions`, {
      headers: { authorization: `Bearer ${deviceB.accessToken}`, cookie: deviceB.cookie },
    });
    assert.equal(listAsB.status, 200);
    const { sessions } = await listAsB.json();
    assert.equal(sessions.length, 2);
    assert.deepEqual(sessions.map((entry) => entry.agentUtilisateur).sort(), ["AppareilA/1.0", "AppareilB/1.0"]);

    const current = sessions.find((entry) => entry.estSessionActuelle);
    assert.ok(current, "exactement une session doit être marquée comme la session courante");
    assert.equal(current.agentUtilisateur, "AppareilB/1.0");
    assert.equal(sessions.filter((entry) => entry.estSessionActuelle).length, 1);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("révoque une session précise (déconnecte l'appareil visé sans toucher aux autres)", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const carrier = await prisma.transporteur.create({ data: { nom: `Revocation ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id, login: `revoke-${suffix}`, nom: "Utilisateur test",
      motDePasseHash: passwordHash, role: "TRANSPORTEUR",
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  async function login(userAgent) {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": userAgent },
      body: JSON.stringify({ login: user.login, motDePasse: password }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    const cookie = (response.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0];
    return { accessToken: body.accessToken, cookie };
  }

  try {
    const deviceA = await login("AppareilA/1.0");
    const deviceB = await login("AppareilB/1.0");

    const listAsA = await fetch(`${baseUrl}/auth/sessions`, {
      headers: { authorization: `Bearer ${deviceA.accessToken}`, cookie: deviceA.cookie },
    });
    const { sessions } = await listAsA.json();
    const sessionB = sessions.find((entry) => entry.agentUtilisateur === "AppareilB/1.0");
    assert.ok(sessionB);

    // Révoquer la session B depuis l'appareil A : la cible se déconnecte, l'appelant continue.
    const revoke = await fetch(`${baseUrl}/auth/sessions/${sessionB.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${deviceA.accessToken}`, cookie: deviceA.cookie },
    });
    assert.equal(revoke.status, 204);
    assert.equal(revoke.headers.get("set-cookie"), null, "révoquer une AUTRE session ne doit pas toucher au cookie de l'appelant");

    const refreshB = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: deviceB.cookie } });
    assert.equal(refreshB.status, 401, "la session B révoquée ne doit plus pouvoir se renouveler");

    const refreshA = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: deviceA.cookie } });
    assert.equal(refreshA.status, 200, "la session A, non visée, doit rester valide");

    // Révoquer deux fois, ou un identifiant inexistant : pas d'effet de bord dangereux, 404.
    const revokeAgain = await fetch(`${baseUrl}/auth/sessions/${sessionB.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${deviceA.accessToken}`, cookie: deviceA.cookie },
    });
    assert.equal(revokeAgain.status, 404);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("révoquer sa propre session courante déconnecte l'appel en cours (le cookie est vidé)", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const carrier = await prisma.transporteur.create({ data: { nom: `Auto ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id, login: `auto-${suffix}`, nom: "Utilisateur test",
      motDePasseHash: passwordHash, role: "TRANSPORTEUR",
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const loginResponse = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: user.login, motDePasse: password }),
    });
    const { accessToken } = await loginResponse.json();
    const cookie = (loginResponse.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0];

    const list = await fetch(`${baseUrl}/auth/sessions`, { headers: { authorization: `Bearer ${accessToken}`, cookie } });
    const { sessions } = await list.json();
    const currentSessionId = sessions.find((entry) => entry.estSessionActuelle).id;

    const revoke = await fetch(`${baseUrl}/auth/sessions/${currentSessionId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${accessToken}`, cookie },
    });
    assert.equal(revoke.status, 204);
    const clearedCookie = revoke.headers.get("set-cookie") ?? "";
    assert.match(clearedCookie, /refreshToken=;/, "révoquer la session courante doit vider le cookie de renouvellement");

    const refreshAfter = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie } });
    assert.equal(refreshAfter.status, 401);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("un utilisateur ne peut pas révoquer la session d'un autre utilisateur (404, pas 204)", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const carrierA = await prisma.transporteur.create({ data: { nom: `Isolation A ${suffix}` } });
  const carrierB = await prisma.transporteur.create({ data: { nom: `Isolation B ${suffix}` } });
  const userA = await prisma.utilisateur.create({
    data: { transporteurId: carrierA.id, login: `iso-a-${suffix}`, nom: "A", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });
  const userB = await prisma.utilisateur.create({
    data: { transporteurId: carrierB.id, login: `iso-b-${suffix}`, nom: "B", motDePasseHash: passwordHash, role: "TRANSPORTEUR" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  async function login(account) {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: account.login, motDePasse: password }),
    });
    const body = await response.json();
    return { accessToken: body.accessToken, cookie: (response.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0] };
  }

  try {
    const sessionA = await login(userA);
    await login(userB);
    const jetonDeB = await prisma.jetonRefresh.findFirstOrThrow({ where: { utilisateurId: userB.id } });

    const crossUserRevoke = await fetch(`${baseUrl}/auth/sessions/${jetonDeB.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${sessionA.accessToken}`, cookie: sessionA.cookie },
    });
    assert.equal(crossUserRevoke.status, 404);

    const jetonDeBToujoursActif = await prisma.jetonRefresh.findUniqueOrThrow({ where: { id: jetonDeB.id } });
    assert.equal(jetonDeBToujoursActif.revoqueAt, null);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: { in: [carrierA.id, carrierB.id] } } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: { in: [carrierA.id, carrierB.id] } } }),
      prisma.transporteur.deleteMany({ where: { id: { in: [carrierA.id, carrierB.id] } } }),
    ]);
  }
});
