// « Rester connecté » (section 4 du cahier des charges) : décochée, le cookie de renouvellement doit
// être un cookie de session (sans Max-Age/Expires), supprimé à la fermeture du navigateur plutôt que
// persistant 30 jours — voir utils/cookies.js, writeRefreshCookie. La préférence doit aussi survivre à
// un renouvellement automatique (voir routes/auth.js, POST /auth/refresh), sinon un simple
// rafraîchissement transformerait silencieusement un cookie de session en cookie persistant.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

function hasPersistence(setCookieHeader) {
  const cookie = setCookieHeader ?? "";
  return /max-age=/i.test(cookie) || /expires=/i.test(cookie);
}

test("remember=false pose un cookie de session, remember=true (ou absent) un cookie de 30 jours", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `Remember ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id, login: `remember-${suffix}`, nom: "Compte testé",
      motDePasseHash: passwordHash, role: "TRANSPORTEUR",
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = (remember) => fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ login: user.login, motDePasse: password, ...(remember === undefined ? {} : { remember }) }),
  });

  try {
    const withoutRememberField = await login(undefined);
    assert.equal(withoutRememberField.status, 200);
    assert.ok(hasPersistence(withoutRememberField.headers.get("set-cookie")), "par défaut (champ absent), la session doit être persistante");

    const rememberTrue = await login(true);
    assert.equal(rememberTrue.status, 200);
    assert.ok(hasPersistence(rememberTrue.headers.get("set-cookie")));

    const rememberFalseResponse = await login(false);
    assert.equal(rememberFalseResponse.status, 200);
    const sessionCookieHeader = rememberFalseResponse.headers.get("set-cookie");
    assert.ok(!hasPersistence(sessionCookieHeader), "remember=false doit poser un cookie sans Max-Age/Expires");
    const sessionCookie = (sessionCookieHeader ?? "").match(/refreshToken=[^;]+/)?.[0];
    assert.ok(sessionCookie);

    // La préférence « ne pas rester connecté » doit être reportée sur le jeton renouvelé.
    const refreshed = await fetch(`${baseUrl}/auth/refresh`, { method: "POST", headers: { cookie: sessionCookie } });
    assert.equal(refreshed.status, 200);
    assert.ok(!hasPersistence(refreshed.headers.get("set-cookie")), "le renouvellement ne doit pas rendre le cookie persistant");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});
