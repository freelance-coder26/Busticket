// Publie une nouvelle version du bundle de mise à jour OTA pour l'app receveur (Capacitor Updater,
// mode "No Cloud" auto-hébergé — voir frontend/capacitor.config.ts et src/routes/app-updates.js).
// Accès direct à la base, sur le même modèle que prisma/seed.js : il n'existe volontairement aucun
// endpoint HTTP d'upload (le corps JSON de l'API est limité à 256 ko, voir src/app.js).
//
// Usage (depuis backend/, après avoir lancé "npm run build" côté frontend) :
//   npm run app-update:publish -- --version 1.2.3
//   npm run app-update:publish -- --version 1.2.3 --plateforme android --dir ../frontend/out
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ZipArchive } from "archiver";
import { PrismaClient } from "@prisma/client";
import "dotenv/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = path.resolve(__dirname, "..", "..", "frontend", "out");

function parseArgs(argv) {
  const args = { plateforme: "android", dir: DEFAULT_DIR };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--version") args.version = argv[(i += 1)];
    else if (arg === "--plateforme") args.plateforme = argv[(i += 1)];
    else if (arg === "--dir") args.dir = path.resolve(argv[(i += 1)]);
    else throw new Error(`Argument inconnu : ${arg}`);
  }
  return args;
}

// Le dossier est ajouté avec destpath=false : son contenu se retrouve directement à la racine du zip
// (index.html à la racine), comme l'exige le plugin Capacitor Updater.
function zipDirectory(dir) {
  return new Promise((resolve, reject) => {
    const archive = new ZipArchive({ zlib: { level: 9 } });
    const chunks = [];
    archive.on("data", (chunk) => chunks.push(chunk));
    archive.on("warning", (error) => { if (error.code !== "ENOENT") reject(error); });
    archive.on("error", reject);
    archive.on("end", () => resolve(Buffer.concat(chunks)));
    archive.directory(dir, false);
    archive.finalize();
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.version) throw new Error("--version est requis (ex: --version 1.2.3).");
  if (!existsSync(path.join(args.dir, "index.html"))) {
    throw new Error(`Aucun index.html trouvé dans ${args.dir} : lancez d'abord "npm run build" côté frontend.`);
  }

  const contenu = await zipDirectory(args.dir);
  // Calculé ici, jamais fourni par qui appelle le script : c'est ce checksum que le plugin natif
  // vérifiera avant d'activer le bundle téléchargé.
  const checksum = createHash("sha256").update(contenu).digest("hex");

  const prisma = new PrismaClient();
  try {
    const existante = await prisma.miseAJourApp.findFirst({
      where: { plateforme: args.plateforme, version: args.version },
      select: { id: true },
    });
    if (existante) {
      await prisma.miseAJourApp.update({ where: { id: existante.id }, data: { checksum, contenu } });
    } else {
      await prisma.miseAJourApp.create({ data: { plateforme: args.plateforme, version: args.version, checksum, contenu } });
    }
    console.log(`Bundle publié : ${args.plateforme} ${args.version} (${contenu.length} octets, sha256 ${checksum}).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
