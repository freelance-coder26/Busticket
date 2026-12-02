// Cache en mémoire du statut actif d'un transporteur, lu par authenticate() à chaque requête pour
// éviter une seconde requête BD systématique : ce statut change rarement (une action manuelle du
// compte plateforme). Invalidé explicitement dès qu'un transporteur est (dés)activé (voir
// routes/transporteurs.js) ; le TTL court n'est qu'un filet de sécurité pour les cas non couverts par
// cette invalidation (plusieurs instances du backend, par exemple).
const TTL_MS = 5000;
const cache = new Map();

export function getCachedTransporteurActif(transporteurId) {
  const entry = cache.get(transporteurId);
  if (!entry || entry.expiresAt <= Date.now()) return undefined;
  return entry.actif;
}

export function setCachedTransporteurActif(transporteurId, actif) {
  cache.set(transporteurId, { actif, expiresAt: Date.now() + TTL_MS });
}

export function invalidateTransporteurActifCache(transporteurId) {
  cache.delete(transporteurId);
}
