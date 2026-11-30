// Le gestionnaire final expose les erreurs prévues en français et journalise les erreurs serveur en JSON structuré,
// avec l'identifiant de corrélation posé par le middleware requestId pour relier un rapport client aux logs serveur.
export function errorHandler(error, request, response, _next) {
  const requestId = request.id;
  if (error.code === "P2002") {
    return response.status(409).json({ erreur: "Cette donnée existe déjà.", code: "DOUBLON", requestId });
  }
  if (error.code === "P2003" || error.code === "P2025") {
    return response.status(409).json({ erreur: "La donnée est liée ou introuvable.", code: "CONFLIT_DONNEES", requestId });
  }
  if (error.status && error.status < 500) {
    return response.status(error.status).json({
      erreur: error.message,
      code: error.code,
      ...(error.details ? { details: error.details } : {}),
      requestId,
    });
  }

  console.error(JSON.stringify({
    level: "error",
    requestId,
    method: request.method,
    path: request.path,
    message: error.message,
    timestamp: new Date().toISOString(),
  }));
  return response.status(500).json({ erreur: "Une erreur interne est survenue.", code: "ERREUR_INTERNE", requestId });
}
