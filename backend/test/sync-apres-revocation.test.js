// Règle « jamais de perte de ventes hors ligne » : un receveur désactivé après avoir déjà vendu des
// tickets hors ligne doit pouvoir les synchroniser malgré tout, alors qu'il ne peut plus se connecter
// ni renouveler son jeton (voir middleware/authenticate.js, authenticateSynchronisationVentes).
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");
const { default: jwt } = await import("jsonwebtoken");
const { OFFLINE_SESSION_MAX_DAYS } = await import("../src/config/business.js");

test("synchronisation tolérante après révocation du compte receveur", { skip: !integrationEnabled }, async () => {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const { default: bcrypt } = await import("bcryptjs");
  const passwordHash = await bcrypt.hash(password, 4);

  const carrier = await prisma.transporteur.create({ data: { nom: `Revoc ${suffix}` } });
  const receiver = await prisma.utilisateur.create({
    data: {
      transporteurId: carrier.id, login: `receveur-${suffix}`, nom: "Receveur révoqué",
      motDePasseHash: passwordHash, role: "RECEVEUR",
    },
  });
  const bus = await prisma.bus.create({ data: { transporteurId: carrier.id, code: `RV${suffix.slice(0, 4)}`, nom: "Bus" } });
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
    data: { transporteurId: carrier.id, prefixeTicket: `RV${suffix.slice(0, 2)}`, nom: "Appareil", receveurId: receiver.id },
  });
  const service = await prisma.service.create({
    data: {
      transporteurId: carrier.id, receveurId: receiver.id, busId: bus.id, ligneId: line.id, appareilId: device.id,
      sens: "ALLER", ligneNomSnapshot: line.nom, busCodeSnapshot: bus.code,
      reperesSnapshot: line.reperes.map(({ id, nom, position }) => ({ id, nom, position })),
      tarifUnitaireGnfSnapshot: 2000,
    },
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const request = (path, token, body) => fetch(`${baseUrl}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const salePayload = () => ({
    clientVenteId: randomUUID(),
    numeroTicket: `${bus.code}-${device.prefixeTicket}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-0001`,
    serviceId: service.id,
    appareilId: device.id,
    troncons: 3,
    prixUnitaireGnf: 2000,
    montantGnf: 6000,
    vendueAtClient: new Date().toISOString(),
  });

  try {
    const loginResponse = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: receiver.login, motDePasse: password }),
    });
    assert.equal(loginResponse.status, 200);
    const { accessToken } = await loginResponse.json();

    // Le transporteur désactive le compte (ex. téléphone volé, receveur remplacé) alors que l'appareil
    // a déjà vendu des tickets hors ligne avec le jeton obtenu juste avant.
    await prisma.utilisateur.update({ where: { id: receiver.id }, data: { actif: false } });

    // Plus de nouvelle connexion ni de renouvellement possible pour ce compte désactivé.
    const loginAfterRevocation = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login: receiver.login, motDePasse: password }),
    });
    assert.equal(loginAfterRevocation.status, 401);
    const blockedByNormalAuth = await request("/services", accessToken);
    assert.equal(blockedByNormalAuth.status, 401);
    assert.equal((await blockedByNormalAuth.json()).code, "COMPTE_INACTIF");

    // Mais la synchronisation des ventes déjà faites avec ce même jeton est acceptée.
    const sync = await request("/sync/ventes", accessToken, { ventes: [salePayload()] });
    assert.equal(sync.status, 200);
    const result = (await sync.json()).ventes[0];
    assert.equal(result.statut, "ACCEPTEE");

    const stored = await prisma.vente.findFirst({ where: { transporteurId: carrier.id, receveurId: receiver.id } });
    assert.ok(stored, "la vente doit être enregistrée malgré la désactivation du compte");

    // Un jeton plus vieux que la fenêtre de grâce hors ligne n'est plus accepté, même pour synchroniser.
    const nowSec = Math.floor(Date.now() / 1000);
    const tropAncien = jwt.sign(
      { sub: receiver.id, role: "RECEVEUR", transporteurId: carrier.id, iat: nowSec - (OFFLINE_SESSION_MAX_DAYS + 1) * 24 * 60 * 60 },
      process.env.JWT_ACCESS_SECRET,
      { algorithm: "HS256", noTimestamp: true },
    );
    const syncTropAncien = await request("/sync/ventes", tropAncien, { ventes: [salePayload()] });
    assert.equal(syncTropAncien.status, 401);
    assert.equal((await syncTropAncien.json()).code, "JETON_INVALIDE");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.$transaction([
      prisma.vente.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.service.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.appareil.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.repere.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.ligne.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.bus.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.jetonRefresh.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.journalAudit.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.utilisateur.deleteMany({ where: { transporteurId: carrier.id } }),
      prisma.transporteur.delete({ where: { id: carrier.id } }),
    ]);
  }
});
