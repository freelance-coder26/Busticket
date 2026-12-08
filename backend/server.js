// Le point d'entrée prépare l'écoute HTTP et ferme proprement le pool Prisma à l'arrêt.
import "dotenv/config";
import app from "./src/app.js";
import { prisma } from "./src/db.js";
// Importé uniquement pour sa validation au chargement (voir config/business.js) : échoue tôt au
// démarrage si JWT_ACCESS_SECRET est absent ou trop court, avant que le serveur n'accepte une requête.
import "./src/config/business.js";

const port = Number(process.env.PORT ?? 5000);
const server = app.listen(port, () => {
  console.log(`API de billetterie disponible sur le port ${port}.`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  });
}
