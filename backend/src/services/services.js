// Un service (= un trajet côté receveur) est ouvert seulement avec des ressources actives du même
// transporteur ; sur le même modèle que synchronizeSale (services/sales.js), une fonction pure
// reçoit une transaction déjà ouverte et un input validé.
import { DEFAULT_FARE_GNF } from "../config/business.js";
import { HttpError } from "../utils/http-error.js";
import { writeAudit } from "./audit.js";

// Le terminus affiché (« 36 - Kaloum ») est le dernier repère en ALLER, le premier en RETOUR : aucune
// colonne dédiée, dérivé des repères déjà enregistrés. Partagé par routes/services.js (config-service,
// liste des services) et services/journees.js (détail figé du rapport journalier).
export function terminusDepuisReperes(reperes, sens) {
  return sens === "RETOUR" ? reperes[0]?.nom ?? null : reperes.at(-1)?.nom ?? null;
}

// Les ventes DUPLICATA ne sont jamais des lignes distinctes (duplicataCount n'est qu'un compteur sur
// la vente d'origine) : seule l'annulation retire une vente du compte du trajet, jamais une réimpression.
function activeSalesWhere(serviceId) {
  return { serviceId, annulation: null };
}

// Regroupe les ventes actives d'un trajet par prix affiché (montant du ticket, pas le tarif au
// tronçon) : c'est ce que l'écran de compte affiche (« 2 000 x 12 = 24 000 ») et ce que le cahier des
// charges appelle « nombre de tickets par prix ». Toujours recalculé à partir des tickets enregistrés,
// jamais d'un total saisi à la main.
export async function ticketsParPrixDuService(transaction, serviceId) {
  const groupes = await transaction.vente.groupBy({
    by: ["montantGnf"],
    where: activeSalesWhere(serviceId),
    _count: true,
  });
  return groupes
    .map((groupe) => ({
      montantGnf: groupe.montantGnf,
      tickets: groupe._count,
      sousTotalGnf: groupe.montantGnf * groupe._count,
    }))
    .sort((gauche, droite) => gauche.montantGnf - droite.montantGnf);
}

// Total attendu = somme des ventes actives (espèces uniquement, aucun autre moyen de paiement dans ce
// cahier des charges) de ce trajet. Recalculé côté serveur à chaque appel : jamais mémorisé tel quel
// avant la clôture, pour que l'écran de compte reflète toujours l'état réel des tickets enregistrés.
async function totalAttenduDuService(transaction, serviceId) {
  const aggregat = await transaction.vente.aggregate({
    where: activeSalesWhere(serviceId),
    _sum: { montantGnf: true },
  });
  return aggregat._sum.montantGnf ?? 0;
}

// Écran de compte (lecture seule, avant confirmation) : ce que le receveur voit pour comparer avec les
// espèces en main. N'enregistre rien, donc rejouable autant de fois que nécessaire sans effet de bord.
export async function compteClotureDuService(transaction, user, tenant, serviceId) {
  const service = await transaction.service.findFirst({
    where: {
      id: serviceId,
      transporteurId: tenant,
      ...(user.role === "RECEVEUR" ? { receveurId: user.id } : {}),
    },
  });
  if (!service) throw new HttpError(404, "Service introuvable.", "SERVICE_INTROUVABLE");
  if (service.statut !== "OUVERT") {
    throw new HttpError(409, "Ce trajet n'est plus ouvert.", "TRAJET_NON_OUVERT");
  }
  const [ticketsParPrix, totalAttenduGnf] = await Promise.all([
    ticketsParPrixDuService(transaction, serviceId),
    totalAttenduDuService(transaction, serviceId),
  ]);
  return { service, ticketsParPrix, totalAttenduGnf };
}

// Clôture d'un trajet : une seule transaction qui fige le total attendu (recalculé ici, jamais confié
// au client), l'écart, et bascule le statut. Un trajet CLOTURE ne peut plus recevoir de vente
// (synchronizeSale vérifie déjà statut === "OUVERT") ni être rouvert (aucune route ne le permet).
export async function closeService(transaction, user, tenant, serviceId, input) {
  const service = await transaction.service.findFirst({
    where: {
      id: serviceId,
      transporteurId: tenant,
      ...(user.role === "RECEVEUR" ? { receveurId: user.id } : {}),
    },
  });
  if (!service) throw new HttpError(404, "Service introuvable.", "SERVICE_INTROUVABLE");
  if (service.statut === "CLOTURE") {
    // Un double appui (ou une reprise après coupure réseau juste après une clôture réussie) ne doit
    // jamais clôturer une seconde fois : on le signale par un code dédié que le client traite comme
    // un succès idempotent plutôt que comme une erreur (voir frontend/app/receveur/page.tsx).
    throw new HttpError(409, "Ce trajet est déjà clôturé.", "TRAJET_DEJA_CLOTURE");
  }
  if (service.statut === "TERMINE") {
    throw new HttpError(409, "Le service est déjà terminé.", "SERVICE_TERMINE");
  }

  const [ticketsParPrix, totalAttenduGnf] = await Promise.all([
    ticketsParPrixDuService(transaction, serviceId),
    totalAttenduDuService(transaction, serviceId),
  ]);
  const ecartGnf = input.especesCompteesGnf - totalAttenduGnf;

  const after = await transaction.service.update({
    where: { id: serviceId },
    data: {
      statut: "CLOTURE",
      finAt: new Date(),
      totalAttenduGnf,
      especesCompteesGnf: input.especesCompteesGnf,
      ecartGnf,
    },
  });

  await writeAudit(transaction, {
    transporteurId: tenant,
    acteurId: user.id,
    action: "SERVICE_CLOTURE",
    entite: "Service",
    entiteId: serviceId,
    avant: { statut: service.statut },
    apres: { statut: "CLOTURE", totalAttenduGnf, especesCompteesGnf: input.especesCompteesGnf, ecartGnf },
  });

  return { service: after, ticketsParPrix, totalAttenduGnf, ecartGnf };
}

export async function createService(transaction, user, tenant, input) {
  const receiverId = user.role === "RECEVEUR" ? user.id : input.receveurId;
  if (!receiverId) throw new HttpError(400, "Le receveur du service est obligatoire.", "RECEVEUR_REQUIS");

  const receiver = await transaction.utilisateur.findFirst({
    where: { id: receiverId, transporteurId: tenant, role: "RECEVEUR", actif: true },
  });
  if (!receiver) {
    throw new HttpError(400, "Receveur invalide pour ce transporteur.", "CONFIG_SERVICE_INVALIDE");
  }

  // Un receveur n'exploite qu'un seul bus, attribué une fois par le transporteur (Utilisateur.busId).
  // Il ouvre donc un trajet avec seulement ligne + terminus (sens) ; le bus choisi côté client est
  // ignoré pour éviter toute incohérence avec l'attribution officielle. Un acteur admin (transporteur
  // ou gestionnaire) qui ouvre un service pour un receveur continue, lui, à choisir le bus explicitement.
  const busId = user.role === "RECEVEUR" ? receiver.busId : input.busId;
  if (!busId) {
    throw new HttpError(422, "Aucun bus n'est attribué à ce receveur. Contactez votre transporteur.", "BUS_NON_ATTRIBUE");
  }

  // Si l'acteur n'a pas précisé d'appareil, on reprend celui déjà attribué au receveur (même logique
  // de rattachement fixe que pour le bus) plutôt que de l'exiger à chaque ouverture de trajet.
  const appareilId = input.appareilId
    ?? (await transaction.appareil.findFirst({
      where: { transporteurId: tenant, receveurId: receiverId, actif: true },
      select: { id: true },
    }))?.id
    ?? null;

  const [bus, line, device, trajetDejaOuvert] = await Promise.all([
    transaction.bus.findFirst({ where: { id: busId, transporteurId: tenant, actif: true } }),
    transaction.ligne.findFirst({
      where: { id: input.ligneId, transporteurId: tenant, actif: true },
      include: { reperes: { orderBy: { position: "asc" } } },
    }),
    appareilId
      ? transaction.appareil.findFirst({
        where: {
          id: appareilId,
          transporteurId: tenant,
          actif: true,
          OR: [{ receveurId: null }, { receveurId: receiverId }],
        },
      })
      : Promise.resolve(null),
    // Exclusivité : un bus ou un receveur ne peut avoir qu'un seul trajet OUVERT à la fois, pour
    // éviter que deux appareils numérotent des tickets simultanément pour le même bus/jour.
    transaction.service.findFirst({
      where: { transporteurId: tenant, statut: "OUVERT", OR: [{ busId }, { receveurId: receiverId }] },
    }),
  ]);
  if (!bus || !line || (appareilId && !device)) {
    throw new HttpError(400, "Bus, ligne ou appareil invalide pour ce transporteur.", "CONFIG_SERVICE_INVALIDE");
  }
  if (trajetDejaOuvert) {
    throw new HttpError(409, "Un trajet est déjà ouvert pour ce bus ou ce receveur. Clôturez-le avant d'en ouvrir un nouveau.", "TRAJET_DEJA_OUVERT");
  }

  const debutAt = new Date();
  const tariff = await transaction.tarifTransporteur.findFirst({
    where: { transporteurId: tenant, dateEffet: { lte: debutAt } },
    orderBy: { dateEffet: "desc" },
  });

  const created = await transaction.service.create({
    data: {
      transporteurId: tenant,
      receveurId: receiverId,
      busId: bus.id,
      ligneId: line.id,
      appareilId: device?.id,
      sens: input.sens,
      debutAt,
      ligneNomSnapshot: line.nom,
      busCodeSnapshot: bus.code,
      reperesSnapshot: line.reperes.map(({ id: stopId, nom, position }) => ({ id: stopId, nom, position })),
      tarifUnitaireGnfSnapshot: tariff?.montantGnf ?? DEFAULT_FARE_GNF,
    },
  });

  await writeAudit(transaction, {
    transporteurId: tenant,
    acteurId: user.id,
    action: "SERVICE_CREE",
    entite: "Service",
    entiteId: created.id,
    apres: created,
  });

  return created;
}
