/**
 * La Guinée n'a jamais d'heure d'été : Africa/Conakry est à UTC+0 toute l'année. On passe quand
 * même par Intl.DateTimeFormat (plutôt qu'un simple toISOString) pour que le calcul du « jour »
 * reste correct même si l'appareil tourne dans un autre fuseau (téléphone mal configuré, tests...).
 * C'est ce jour qui sert de clé au compteur de tickets : un même bus repart à 0001 chaque jour.
 */
const FORMATTER = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Africa/Conakry",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** @param {Date | string | number} date @returns {string} Le jour au format AAAAMMJJ. */
export function jourConakry(date) {
  const parts = FORMATTER.formatToParts(new Date(date));
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}${lookup.month}${lookup.day}`;
}

const DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Conakry", dateStyle: "short" });
const HEURE_FORMATTER = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Africa/Conakry",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** @param {Date | string | number} date @returns {string} JJ/MM/AAAA, pour l'affichage sur le ticket. */
export function dateAffichageConakry(date) {
  return DATE_FORMATTER.format(new Date(date));
}

/** @param {Date | string | number} date @returns {string} HH:MM, pour l'affichage sur le ticket. */
export function heureAffichageConakry(date) {
  return HEURE_FORMATTER.format(new Date(date));
}
