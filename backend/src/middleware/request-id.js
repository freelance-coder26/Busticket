// Un identifiant de corrélation attaché à chaque requête permet de relier un rapport client aux logs serveur.
import { randomUUID } from "node:crypto";

export function requestId(request, response, next) {
  const id = request.headers["x-request-id"] || randomUUID();
  request.id = id;
  response.setHeader("x-request-id", id);
  next();
}
