// Les règles centralisées évitent de disperser des valeurs provisoires dans les routes.
import jwt from "jsonwebtoken";

function configuredInteger(name, fallback, minimum = 1) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(`${name} doit être un entier supérieur ou égal à ${minimum}.`);
  }
  return value;
}

// Valide au démarrage (pas seulement au premier jwt.sign) en rejouant la même validation que
// jsonwebtoken fera réellement, plutôt que de réimplémenter ses règles de format par une regex.
function configuredJwtDuration(name, fallback) {
  const value = process.env[name] ?? fallback;
  try {
    jwt.sign({}, "0".repeat(32), { expiresIn: value });
  } catch {
    throw new Error(`${name} doit être une durée valide pour jsonwebtoken (ex. "15m", "1h", "7d", ou un nombre de secondes).`);
  }
  return value;
}

function configuredSecret(name, minimumLength) {
  const value = process.env[name];
  if (!value || value.length < minimumLength) {
    throw new Error(`${name} doit être défini avec au moins ${minimumLength} caractères.`);
  }
  return value;
}

// Facultatif : permet de faire tourner JWT_ACCESS_SECRET sans invalider en une seconde tous les jetons
// déjà émis (voir JWT_ACCESS_SECRETS_VERIFY plus bas et la procédure dans deploiement-et-sauvegardes.md).
function configuredOptionalSecret(name, minimumLength) {
  const value = process.env[name];
  if (!value) return undefined;
  if (value.length < minimumLength) {
    throw new Error(`${name} doit être défini avec au moins ${minimumLength} caractères.`);
  }
  return value;
}

// Validé une seule fois ici (plutôt que redondamment dans server.js, authenticate.js et auth-tokens.js) :
// toujours vrai au moment où ce module est évalué, car chaque point d'entrée (server.js au démarrage,
// chaque test via `await import("../src/app.js")`) charge dotenv et pose JWT_ACCESS_SECRET avant d'importer
// ce module, directement ou via app.js.
export const JWT_ACCESS_SECRET = configuredSecret("JWT_ACCESS_SECRET", 32);
// Ancienne valeur de JWT_ACCESS_SECRET, le temps d'une rotation : seul JWT_ACCESS_SECRET sert à signer
// (voir auth-tokens.js), mais un jeton déjà émis sous l'ancienne clé reste vérifiable jusqu'à son
// expiration naturelle — jusqu'à OFFLINE_SESSION_MAX_DAYS pour un appareil receveur resté hors ligne.
const JWT_ACCESS_SECRET_PREVIOUS = configuredOptionalSecret("JWT_ACCESS_SECRET_PREVIOUS", 32);
export const JWT_ACCESS_SECRETS_VERIFY = JWT_ACCESS_SECRET_PREVIOUS
  ? [JWT_ACCESS_SECRET, JWT_ACCESS_SECRET_PREVIOUS]
  : [JWT_ACCESS_SECRET];

export const DEFAULT_FARE_GNF = configuredInteger("DEFAULT_FARE_GNF", 2000);
export const OFFLINE_SESSION_MAX_DAYS = configuredInteger("OFFLINE_SESSION_MAX_DAYS", 14);
export const CLOCK_SKEW_WARNING_MS = configuredInteger("CLOCK_SKEW_WARNING_MS", 5 * 60 * 1000, 0);
// Nombre de boutons de prix affichés sur l'écran de vente du receveur (1 à N tronçons). Un paramètre,
// jamais une valeur codée en dur dans l'interface : chaque bouton = n tronçons × tarif unitaire du service.
export const MAX_TRONCONS_BOUTONS = configuredInteger("MAX_TRONCONS_BOUTONS", 6);
export const ACCESS_TOKEN_TTL = configuredJwtDuration("ACCESS_TOKEN_TTL", "15m");
export const REFRESH_TOKEN_TTL_DAYS = configuredInteger("REFRESH_TOKEN_TTL_DAYS", 30);
export const SERVICE_SILENT_THRESHOLD_MINUTES = configuredInteger("SERVICE_SILENT_THRESHOLD_MINUTES", 90);

// Cette matrice est la source unique des autorisations serveur, modifiable selon la validation métier.
export const PERMISSIONS = Object.freeze({
  transporteurs: ["ADMIN_PLATEFORME"],
  bus: ["TRANSPORTEUR", "GESTIONNAIRE"],
  lignes: ["TRANSPORTEUR", "GESTIONNAIRE"],
  // Lecture seule : le receveur doit pouvoir lister les lignes et leurs repères pour choisir un
  // terminus à l'ouverture d'un trajet, sans avoir le droit de créer/modifier des lignes.
  lignesLecture: ["TRANSPORTEUR", "GESTIONNAIRE", "RECEVEUR"],
  tarifs: ["TRANSPORTEUR"],
  utilisateurs: ["TRANSPORTEUR", "GESTIONNAIRE"],
  // Un chauffeur n'a pas de compte : sa gestion suit les mêmes droits que celle des receveurs
  // (page « Équipe »), voir services/chauffeurs.js et routes/chauffeurs.js.
  chauffeurs: ["TRANSPORTEUR", "GESTIONNAIRE"],
  appareils: ["TRANSPORTEUR"],
  // Tableau de bord transporteur (GET /dashboard) : même lectorat que l'ancien tableau de bord
  // basé sur /rapports, pour ne retirer d'accès à personne.
  dashboard: ["TRANSPORTEUR", "CONTROLEUR"],
  services: ["TRANSPORTEUR", "GESTIONNAIRE", "RECEVEUR"],
  ventesLecture: ["TRANSPORTEUR", "GESTIONNAIRE", "RECEVEUR", "CONTROLEUR"],
  ventesAnnulation: ["TRANSPORTEUR"],
  rapports: ["TRANSPORTEUR", "CONTROLEUR"],
  // Lecture : le receveur ne voit que ses propres rapports journaliers (filtré par receveurId dans la
  // route), le transporteur/gestionnaire/contrôleur voient ceux de leur transporteur. La clôture de
  // journée elle-même reste réservée au rôle RECEVEUR (vérifié dans la route, pas ici).
  journees: ["TRANSPORTEUR", "GESTIONNAIRE", "RECEVEUR", "CONTROLEUR"],
  audit: ["TRANSPORTEUR"],
});
