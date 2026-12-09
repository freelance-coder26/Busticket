// Routes publiques de mise à jour OTA (Capacitor Updater, app receveur) : aucune authentification,
// consommées par le plugin natif, voir src/routes/app-updates.js. Plateforme de test générée
// aléatoirement pour ne jamais dépendre (ni interférer) avec de vraies versions "android" publiées
// dans la base de développement par backend/scripts/publish-app-update.js.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString("base64url");
const integrationEnabled = Boolean(process.env.DATABASE_URL);
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");

test("mises à jour OTA : dernière version, téléchargement du bundle, 404 si absente", { skip: !integrationEnabled }, async () => {
  const plateforme = `test-${randomBytes(6).toString("hex")}`;
  const version = "1.0.0-test";
  const contenu = Buffer.from("PK\x03\x04 contenu factice du zip");
  const checksum = createHash("sha256").update(contenu).digest("hex");

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  try {
    // Aucune version publiée pour cette plateforme (jamais utilisée ailleurs).
    const notFoundLatest = await fetch(`${baseUrl}/app-updates/${plateforme}/latest`);
    assert.equal(notFoundLatest.status, 404);

    // Format de plateforme invalide (majuscule) : rejeté avant toute requête en base.
    const badPlateforme = await fetch(`${baseUrl}/app-updates/${plateforme.toUpperCase()}/latest`);
    assert.equal(badPlateforme.status, 400);

    await prisma.miseAJourApp.create({ data: { plateforme, version, checksum, contenu } });

    const latest = await fetch(`${baseUrl}/app-updates/${plateforme}/latest`);
    assert.equal(latest.status, 200);
    const latestBody = await latest.json();
    assert.equal(latestBody.version, version);
    assert.equal(latestBody.checksum, checksum);
    assert.equal(latestBody.bundleUrl, `/app-updates/${plateforme}/bundle/${version}`);

    const bundle = await fetch(`${baseUrl}${latestBody.bundleUrl}`);
    assert.equal(bundle.status, 200);
    assert.equal(bundle.headers.get("content-type"), "application/zip");
    const bundleBuffer = Buffer.from(await bundle.arrayBuffer());
    assert.deepEqual(bundleBuffer, contenu);

    const missingVersion = await fetch(`${baseUrl}/app-updates/${plateforme}/bundle/9.9.9-absente`);
    assert.equal(missingVersion.status, 404);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await prisma.miseAJourApp.deleteMany({ where: { plateforme } });
  }
});
