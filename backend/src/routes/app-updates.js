// Mise à jour OTA de l'app receveur (Capacitor Updater, mode "No Cloud" auto-hébergé, voir
// frontend/capacitor.config.ts). Routes publiques : l'app peut vérifier une mise à jour avant même
// toute connexion, et le plugin natif télécharge le zip lui-même, sans jeton d'authentification.
// La publication d'une nouvelle version se fait uniquement via backend/scripts/publish-app-update.js
// (accès direct à la base, comme prisma/seed.js), jamais par un endpoint d'upload authentifié : le
// corps JSON global est limité à 256 ko (voir app.js) et un bundle zip dépasse largement cette taille.
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { HttpError } from "../utils/http-error.js";
import { parseBody } from "../utils/validation.js";

const router = Router();

// Seule l'app receveur ("android") est packagée en APK aujourd'hui (voir
// frontend/capacitor.config.ts) ; un simple format de slug (pas un enum figé) laisse la porte ouverte
// à une autre plateforme (ex. "ios") sans toucher cette route le jour où elle existerait.
const plateformeSchema = z.string().trim().regex(/^[a-z0-9-]{1,30}$/, "Plateforme invalide.");
const versionSchema = z.string().trim().regex(/^[a-zA-Z0-9._-]{1,40}$/, "Version invalide.");

router.get("/app-updates/:plateforme/latest", async (request, response) => {
  const plateforme = parseBody(plateformeSchema, request.params.plateforme);
  const derniere = await prisma.miseAJourApp.findFirst({
    where: { plateforme },
    orderBy: { createdAt: "desc" },
    select: { version: true, checksum: true },
  });
  if (!derniere) throw new HttpError(404, "Aucune mise à jour disponible.", "MISE_A_JOUR_INTROUVABLE");
  response.json({
    version: derniere.version,
    checksum: derniere.checksum,
    // Chemin relatif : c'est au client (qui connaît déjà l'URL de base de l'API) de le résoudre en
    // URL absolue avant de la donner au plugin Capacitor Updater, qui télécharge lui-même via HTTP natif.
    bundleUrl: `/app-updates/${plateforme}/bundle/${derniere.version}`,
  });
});

router.get("/app-updates/:plateforme/bundle/:version", async (request, response) => {
  const plateforme = parseBody(plateformeSchema, request.params.plateforme);
  const version = parseBody(versionSchema, request.params.version);
  const bundle = await prisma.miseAJourApp.findFirst({
    where: { plateforme, version },
    select: { contenu: true },
  });
  if (!bundle) throw new HttpError(404, "Version introuvable.", "VERSION_INTROUVABLE");
  response
    .set("Content-Type", "application/zip")
    .set("Content-Disposition", `attachment; filename="${plateforme}-${version}.zip"`)
    .send(Buffer.from(bundle.contenu));
});

export default router;
