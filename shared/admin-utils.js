import { calculateFare } from "./fare.js";

export const ADMIN_PAGES = [
  { id: "dashboard", label: "Tableau de bord", roles: ["TRANSPORTEUR", "CONTROLEUR"] },
  { id: "bus", label: "Bus", roles: ["TRANSPORTEUR", "GESTIONNAIRE"], group: "reseau" },
  // Remplace l'ancienne page "Comptes" (id "utilisateurs") : chauffeurs et receveurs sur des onglets
  // séparés pour tous, gestionnaires/contrôleurs en onglets supplémentaires pour le seul TRANSPORTEUR
  // (un gestionnaire ne gère que des comptes receveur, voir backend/src/routes/utilisateurs.js). Déclarée
  // avant "lignes" : ordre de la sidebar (section 4, maquette) = Tableau de bord, Bus, Équipe, Lignes…
  { id: "equipe", label: "Équipe", roles: ["TRANSPORTEUR", "GESTIONNAIRE"], group: "equipe" },
  { id: "lignes", label: "Lignes", roles: ["TRANSPORTEUR", "GESTIONNAIRE"], group: "reseau" },
  { id: "appareils", label: "Appareils", roles: ["TRANSPORTEUR"], group: "equipe" },
  { id: "services", label: "Services", roles: ["TRANSPORTEUR", "GESTIONNAIRE"], group: "activite" },
  { id: "ventes", label: "Tickets vendus", roles: ["TRANSPORTEUR", "GESTIONNAIRE", "CONTROLEUR"], group: "activite" },
  // Sa propre entrée de menu, au même niveau que "Tickets vendus" (pas une sous-section de "Lignes") :
  // voir AdminFeaturePages, bloc "tarifs". Réservé TRANSPORTEUR (voir backend/src/config/business.js,
  // PERMISSIONS.tarifs), comme avant.
  { id: "tarifs", label: "Tarifs", roles: ["TRANSPORTEUR"], group: "activite" },
  // Ancien tableau de bord (indicateurs détaillés par période : écarts par bus, services silencieux,
  // export CSV/Excel) conservé tel quel sous un autre nom, pour ne perdre aucune de ces données alors
  // que "dashboard" devient le nouvel aperçu du jour (section 5 du cahier des charges Équipe/Dashboard).
  { id: "analyse", label: "Analyse de période", roles: ["TRANSPORTEUR", "CONTROLEUR"], group: "activite" },
  // Instantanés figés par les receveurs à la clôture de leur journée (voir backend/src/routes/journees.js) :
  // lecture seule ici, la clôture elle-même ne se fait que depuis l'application receveur.
  { id: "journees", label: "Rapports journaliers", roles: ["TRANSPORTEUR", "GESTIONNAIRE", "CONTROLEUR"], group: "activite" },
  { id: "audit", label: "Journal d’audit", roles: ["TRANSPORTEUR"], group: "activite" },
  { id: "plateforme", label: "Vue d’ensemble", roles: ["ADMIN_PLATEFORME"] },
  { id: "transporteurs", label: "Transporteurs", roles: ["ADMIN_PLATEFORME"] },
];

// Onglets de la page Équipe par rôle (section 4 du cahier des charges) : jamais un nouveau rôle, juste
// quels comptes existants un rôle peut voir dans cette page à onglets.
export const EQUIPE_ONGLETS = {
  TRANSPORTEUR: ["chauffeurs", "receveurs", "gestionnaires", "controleurs"],
  GESTIONNAIRE: ["chauffeurs", "receveurs"],
};

export function ongletsEquipePourRole(role) {
  return EQUIPE_ONGLETS[role] ?? [];
}

// Regroupe les pages d'une même famille métier sous une seule entrée de sidebar (voir l'audit de
// l'espace transporteur : 10 pages à plat n'étaient pas praticables). Ne change jamais les droits par
// rôle, qui restent vérifiés page par page via `roles` ci-dessus et côté serveur par `authorize()`.
export const ADMIN_GROUPS = [
  { id: "reseau", label: "Réseau" },
  { id: "equipe", label: "Équipe" },
  { id: "activite", label: "Activité" },
];

export function pagesForRole(role) {
  return ADMIN_PAGES.filter((page) => page.roles.includes(role));
}

// Structure affichée par la sidebar : pages autonomes telles quelles, pages groupées rattachées une
// seule fois à leur entrée de groupe (ordre de première apparition dans ADMIN_PAGES).
export function navForRole(role) {
  const pages = pagesForRole(role);
  const seenGroups = new Set();
  const nav = [];
  for (const page of pages) {
    if (!page.group) {
      nav.push({ kind: "page", id: page.id, label: page.label });
      continue;
    }
    if (seenGroups.has(page.group)) continue;
    seenGroups.add(page.group);
    const group = ADMIN_GROUPS.find((candidate) => candidate.id === page.group);
    nav.push({
      kind: "group",
      id: group.id,
      label: group.label,
      pages: pages.filter((candidate) => candidate.group === page.group).map(({ id, label }) => ({ id, label })),
    });
  }
  return nav;
}

export function formatGnf(amount) {
  if (!Number.isSafeInteger(amount)) {
    throw new TypeError("Le montant GNF doit être un entier sûr.");
  }
  return `${new Intl.NumberFormat("fr-FR").format(amount).replace(/\u202f/g, " ")} GNF`;
}

export function formatDate(value, options) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", options ?? {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function validateStops(stops) {
  const errors = [];
  if (!Array.isArray(stops) || stops.length < 2) {
    errors.push("Une ligne doit comporter au moins deux repères.");
    return errors;
  }

  stops.forEach((stop, index) => {
    if (typeof stop.nom !== "string" || !stop.nom.trim()) {
      errors.push(`Le nom du repère ${index + 1} est obligatoire.`);
    }
    if (!Number.isSafeInteger(Number(stop.position)) || String(stop.position).trim() === "") {
      errors.push(`La position du repère ${index + 1} doit être un entier.`);
    } else if (index > 0 && Number(stop.position) <= Number(stops[index - 1].position)) {
      errors.push("Les positions doivent être strictement croissantes.");
    }
  });
  return errors;
}

export function validateCancellationReason(reason) {
  return typeof reason === "string" && reason.trim().length >= 3
    ? null
    : "Le motif d’annulation doit contenir au moins 3 caractères.";
}

export function simulateFare({ stops, boardingStopId, destinationStopId, direction, unitFareGnf }) {
  return calculateFare({ stops, boardingStopId, destinationStopId, direction, unitFareGnf });
}

const API_ERROR_MESSAGES = {
  AUTHENTIFICATION_REQUISE: "Veuillez vous connecter pour continuer.",
  JETON_INVALIDE: "Votre session a expiré. Veuillez vous reconnecter.",
  COMPTE_INACTIF: "Ce compte est inactif ou introuvable.",
  DROITS_INSUFFISANTS: "Vous n’avez pas les droits nécessaires pour cette action.",
  TENANT_REQUIS: "Cette action est réservée à un compte transporteur.",
  DONNEES_INVALIDES: "Les informations saisies sont invalides.",
  REPERES_INVALIDES: "Vérifiez l’ordre et la position des repères.",
  BUS_AVEC_SERVICES: "Ce bus ne peut pas être supprimé car il possède des services.",
  LIGNE_AVEC_SERVICES: "Cette ligne ne peut pas être supprimée car elle possède des services.",
  VENTE_DEJA_ANNULEE: "Cette vente est déjà annulée.",
  VENTE_INTROUVABLE: "Cette vente est introuvable.",
  PERIODE_INVALIDE: "La période sélectionnée est invalide.",
  ERREUR_INTERNE: "Une erreur serveur est survenue. Réessayez plus tard.",
  MOT_DE_PASSE_A_CHANGER: "Vous devez changer votre mot de passe avant de continuer. Déconnectez-vous puis reconnectez-vous pour y être invité.",
  COMPTE_VERROUILLE: "Trop de tentatives. Réessayez dans quelques minutes.",
  MOT_DE_PASSE_TROP_FAIBLE: "Ce mot de passe est trop simple ou identique à votre identifiant.",
};

export function translateApiError(code, message) {
  if (code && API_ERROR_MESSAGES[code]) return API_ERROR_MESSAGES[code];
  return message || "Une erreur inattendue est survenue.";
}
