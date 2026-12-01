// Africa/Conakry est à UTC+0 toute l'année (aucune heure d'été) : la date calendaire locale est donc
// toujours identique à la date UTC. Même convention que backend/src/utils/date-range.js et que
// frontend/features/receiver/ticket/jour-conakry.js (qui utilise le format AAAAMMJJ sans tirets pour
// la numérotation des tickets ; ici on garde AAAA-MM-JJ, le format déjà utilisé par parseDateRange et
// par le regroupement quotidien de reports.js).

/** @param {Date} date @returns {string} Le jour local Africa/Conakry, au format AAAA-MM-JJ. */
export function dateJourConakry(date) {
  return date.toISOString().slice(0, 10);
}

/** @param {string} dateJour AAAA-MM-JJ @returns {{ start: Date, end: Date }} Bornes UTC du jour (fin exclue). */
export function bornesJourConakry(dateJour) {
  const start = new Date(`${dateJour}T00:00:00.000Z`);
  const end = new Date(start.getTime());
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}
