// Verrouillage de compte après 5 échecs de connexion consécutifs (section 3 du cahier des charges) :
// voir routes/auth.js, enregistrerEchecConnexion. Le blocage est temporaire (15 minutes) et remis à
// zéro par une connexion réussie ; un identifiant inexistant n'a pas de ligne à verrouiller.
//
// Les compteurs intermédiaires (3 échecs, 4 échecs, blocage déjà expiré) sont posés directement en
// base plutôt que rejoués tentative par tentative : /auth/login est aussi limité à 10 requêtes/15 min
// par IP (voir app.js), qu'un test à coups de boucles d'échecs réels épuiserait à lui seul. Seules les
// transitions qui comptent (l'échec qui déclenche le verrou, la tentative bloquée, le déblocage) passent
// par la vraie route.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("5 échecs verrouillent le compte 15 minutes, remis à zéro par une connexion réussie", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `Verrou ${suffix}` } });
  const user = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id, login: `verrou-${suffix}`, nom: "Compte testé",
      motDePasseHash: passwordHash, role: "TRANSPORTEUR", tentativesEchouees: 2,
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = (motDePasse) => fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ login: user.login, motDePasse }),
  });

  try {
    // Un compte avec déjà quelques échecs enregistrés (ex. 2) voit son compteur remis à zéro par une
    // connexion réussie, plutôt que de continuer à s'accumuler d'une session à l'autre.
    const success = await login(password);
    assert.equal(success.status, 200);
    const afterSuccess = await prisma.utilisateur.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(afterSuccess.tentativesEchouees, 0);
    assert.equal(afterSuccess.verrouJusqua, null);

    // Un compte déjà à 4 échecs : le 5e (celui-ci, réel) doit poser le verrou.
    await prisma.utilisateur.update({ where: { id: user.id }, data: { tentativesEchouees: 4 } });
    const fifthFailure = await login("mauvais-mot-de-passe");
    assert.equal(fifthFailure.status, 401);
    const afterFifthFailure = await prisma.utilisateur.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(afterFifthFailure.tentativesEchouees, 5);
    assert.ok(afterFifthFailure.verrouJusqua && afterFifthFailure.verrouJusqua > new Date());

    // Même avec le bon mot de passe, un compte verrouillé reste refusé pendant la fenêtre de blocage.
    const lockedEvenWithRightPassword = await login(password);
    assert.equal(lockedEvenWithRightPassword.status, 423);
    assert.equal((await lockedEvenWithRightPassword.json()).code, "COMPTE_VERROUILLE");

    // Le blocage est temporaire : une fois la fenêtre passée (simulée ici plutôt qu'attendue), la
    // connexion redevient possible et remet le compteur à zéro.
    await prisma.utilisateur.update({ where: { id: user.id }, data: { verrouJusqua: new Date(Date.now() - 1000) } });
    const unlockedAfterWindow = await login(password);
    assert.equal(unlockedAfterWindow.status, 200);
    const afterUnlock = await prisma.utilisateur.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(afterUnlock.tentativesEchouees, 0);
    assert.equal(afterUnlock.verrouJusqua, null);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});

test("un identifiant inexistant n'est jamais verrouillé (pas de ligne à bloquer)", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    for (let i = 0; i < 2; i += 1) {
      const response = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ login: `inexistant-${suffix}`, motDePasse: "peu-importe" }),
      });
      assert.equal(response.status, 401);
      assert.equal((await response.json()).code, "IDENTIFIANTS_INVALIDES");
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
