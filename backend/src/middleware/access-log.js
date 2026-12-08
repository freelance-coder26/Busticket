// Journal d'accès HTTP structuré (JSON), auto-hébergé : aucun compte ni service tiers. Corrélé avec le
// requestId posé par ./request-id.js pour relier une requête précise aux logs serveur (voir error-handler.js
// qui journalise déjà les erreurs 500 sous la même forme).
export function accessLog(request, response, next) {
  const debut = process.hrtime.bigint();
  response.on("finish", () => {
    const dureeMs = Number(process.hrtime.bigint() - debut) / 1e6;
    console.log(JSON.stringify({
      level: "info",
      requestId: request.id,
      method: request.method,
      path: request.path,
      statusCode: response.statusCode,
      dureeMs: Math.round(dureeMs),
      timestamp: new Date().toISOString(),
    }));
  });
  next();
}
