// Teste la rotation à usage unique du jeton de renouvellement, transmis via cookie HttpOnly.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("un jeton de renouvellement déjà utilisé est rejeté (détection de réemploi)", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const carrier = await prisma.transporteur.create({ data: { nom: `Auth ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id,
      login: `auth-${suffix}`,
      nom: "Utilisateur test",
      motDePasseHash: passwordHash,
      role: "TRANSPORTEUR",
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
    assert.equal(loginResponse.status, 200);
    const refreshCookie = (loginResponse.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0];
    assert.ok(refreshCookie, "le cookie de renouvellement doit être posé à la connexion");

    const firstRefresh = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { cookie: refreshCookie },
    });
    assert.equal(firstRefresh.status, 200);
    assert.ok((await firstRefresh.json()).accessToken);

    // Le même cookie, déjà révoqué par la rotation ci-dessus, ne doit plus jamais fonctionner.
    const reuseAttempt = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { cookie: refreshCookie },
    });
    assert.equal(reuseAttempt.status, 401);
    assert.equal((await reuseAttempt.json()).code, "REFRESH_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("le rejeu d'un jeton déjà utilisé révoque aussi les autres sessions actives de l'utilisateur", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const carrier = await prisma.transporteur.create({ data: { nom: `Auth ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id,
      login: `auth-${suffix}`,
      nom: "Utilisateur test",
      motDePasseHash: passwordHash,
      role: "TRANSPORTEUR",
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    async function login() {
      const response = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ login: user.login, motDePasse: password }),
      });
      assert.equal(response.status, 200);
      return (response.headers.get("set-cookie") ?? "").match(/refreshToken=[^;]+/)?.[0];
    }

    // Deux connexions simulent deux appareils/sessions distincts pour le même utilisateur.
    const cookieA = await login();
    const cookieB = await login();
    assert.ok(cookieA && cookieB && cookieA !== cookieB);

    // La session A tourne une fois (son premier cookie devient obsolète), puis le même cookie est rejoué.
    const rotated = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: cookieA } });
    assert.equal(rotated.status, 200);
    const reuse = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: cookieA } });
    assert.equal(reuse.status, 401);

    // La session B, pourtant jamais rejouée, doit être révoquée par précaution.
    const sessionBAfterReuse = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: cookieB } });
    assert.equal(sessionBAfterReuse.status, 401);
    assert.equal((await sessionBAfterReuse.json()).code, "REFRESH_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("espace refuse un rôle qui ne correspond pas, avant même d'émettre un jeton", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);
  const carrier = await prisma.transporteur.create({ data: { nom: `Espace ${suffix}` } });
  const owner = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id, login: `owner-${suffix}`, nom: "Transporteur",
      motDePasseHash: passwordHash, role: "TRANSPORTEUR",
    },
  });
  const platformAdmin = await prisma.utilisateur.create({
    data: { login: `admin-${suffix}`, nom: "Admin plateforme", motDePasseHash: passwordHash, role: "ADMIN_PLATEFORME" },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = (account, espace) => fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ login: account.login, motDePasse: password, espace }),
  });
  try {
    // Un compte transporteur refusé sur l'espace plateforme, et réciproquement : aucun cookie de
    // renouvellement n'est posé (pas de Set-Cookie), donc aucun jeton n'a été émis avant le refus.
    // Le message est volontairement identique à un échec d'identifiants (voir backend/src/routes/auth.js)
    // pour ne pas transformer ce point de connexion en oracle de validation de mot de passe.
    const ownerOnPlatform = await login(owner, "plateforme");
    assert.equal(ownerOnPlatform.status, 401);
    assert.equal((await ownerOnPlatform.json()).code, "IDENTIFIANTS_INVALIDES");
    assert.equal(ownerOnPlatform.headers.get("set-cookie"), null);

    const adminOnStandard = await login(platformAdmin, "standard");
    assert.equal(adminOnStandard.status, 401);
    assert.equal((await adminOnStandard.json()).code, "IDENTIFIANTS_INVALIDES");
    assert.equal(adminOnStandard.headers.get("set-cookie"), null);

    // Le bon espace pour le bon rôle continue de fonctionner normalement.
    const ownerOnStandard = await login(owner, "standard");
    assert.equal(ownerOnStandard.status, 200);
    const adminOnPlatform = await login(platformAdmin, "plateforme");
    assert.equal(adminOnPlatform.status, 200);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
    await prisma.jetonRefresh.deleteMany({ where: { utilisateurId: platformAdmin.id } });
    await prisma.utilisateur.delete({ where: { id: platformAdmin.id } });
  }
});

test("une requête de renouvellement avec une origine non autorisée est refusée", { skip: !integrationEnabled }, async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const response = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { origin: "https://site-malveillant.example", cookie: "refreshToken=invalide" },
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, "ORIGINE_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

// Sans en-tête Origin (navigateur non standard, proxy qui le retire), verify-origin se replie sur
// Referer plutôt que de laisser passer sans aucun contrôle.
test("une requête de renouvellement sans Origin mais avec un Referer non autorisé est refusée", { skip: !integrationEnabled }, async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const response = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { referer: "https://site-malveillant.example/formulaire", cookie: "refreshToken=invalide" },
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, "ORIGINE_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

// Un Referer autorisé passe le contrôle CSRF (l'échec qui suit vient du jeton, pas de l'origine).
test("une requête de renouvellement sans Origin mais avec un Referer autorisé passe le contrôle CSRF", { skip: !integrationEnabled }, async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const response = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { referer: `${process.env.WEB_ORIGIN}/connexion`, cookie: "refreshToken=invalide" },
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, "REFRESH_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
