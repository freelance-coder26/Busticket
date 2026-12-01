// Clôture de journée : contrairement aux autres services/*.js, cette fonction gère elle-même sa
// transaction (au lieu d'en recevoir une toute faite de la route) parce qu'elle a besoin d'une phase
// de lecture/contrôle *avant* toute écriture, dont l'échec doit quand même laisser une trace d'audit.
// `db` accepte indifféremment le client Prisma global ou un client de transaction (même API).
import { prisma } from "../db.js";
import { HttpError } from "../utils/http-error.js";
import { writeAudit } from "./audit.js";
import { terminusDepuisReperes, ticketsParPrixDuService } from "./services.js";
import { dateJourConakry } from "../utils/jour-conakry.js";

// Relit, pour chaque trajet candidat, le total actif réel des ventes (hors annulées) et le compare au
// total figé à la clôture du trajet. Une différence ne peut venir que d'une annulation effectuée APRÈS
// la clôture du trajet (aucune autre route ne touche Service.totalAttenduGnf) : c'est précisément
// l'anomalie que le cahier des charges demande de détecter avant de figer le rapport journalier.
async function detecterAnomalies(db, services) {
  const anomalies = [];
  for (const service of services) {
    const aggregat = await db.vente.aggregate({
      where: { serviceId: service.id, annulation: null },
      _sum: { montantGnf: true },
    });
    const totalRecalcule = aggregat._sum.montantGnf ?? 0;
    if (totalRecalcule !== service.totalAttenduGnf) {
      anomalies.push({ serviceId: service.id, totalFige: service.totalAttenduGnf, totalRecalcule });
    }
  }
  return anomalies;
}

// Les trajets CLOTURE pas encore inclus dans un rapport, groupés par jour local Africa/Conakry (celui
// de leur heure de DÉBUT, pas de leur clôture : un trajet démarré à 23h40 et clôturé à 0h15 reste dans
// la journée où il a commencé).
async function trajetsEnAttente(db, tenant, receveurId) {
  const candidats = await db.service.findMany({
    where: { transporteurId: tenant, receveurId, statut: "CLOTURE", rapportJournalierId: null },
    orderBy: { debutAt: "asc" },
  });
  const parJour = new Map();
  for (const service of candidats) {
    const jour = dateJourConakry(service.debutAt);
    (parJour.get(jour) ?? parJour.set(jour, []).get(jour)).push(service);
  }
  return parJour;
}

// Détermine si ce receveur peut clôturer une journée maintenant, et laquelle : la plus ancienne encore
// en attente, pour rattraper chronologiquement un éventuel retard (plusieurs jours sans connexion).
export async function etatJournee(db, tenant, receveurId) {
  const trajetOuvert = await db.service.findFirst({
    where: { transporteurId: tenant, receveurId, statut: "OUVERT" },
    select: { id: true },
  });
  if (trajetOuvert) {
    return {
      peutCloturer: false,
      code: "TRAJET_OUVERT",
      raison: "Un trajet est ouvert : clôturez-le avant de clôturer la journée.",
      dateJour: null,
      trajetsEligibles: 0,
    };
  }

  const parJour = await trajetsEnAttente(db, tenant, receveurId);
  if (!parJour.size) {
    return {
      peutCloturer: false,
      code: "AUCUN_TRAJET_CLOTURE",
      raison: "Aucun trajet clôturé n'est en attente de rapport.",
      dateJour: null,
      trajetsEligibles: 0,
    };
  }

  const dateJour = [...parJour.keys()].sort()[0];
  return { peutCloturer: true, code: null, raison: null, dateJour, trajetsEligibles: parJour.get(dateJour).length };
}

// Clôture de la journée : contrôle de cohérence d'abord (hors transaction, pour que l'anomalie reste
// tracée dans le journal d'audit même quand on bloque), puis une seule transaction qui fige le rapport
// et rattache ses trajets. Le double appui est couvert par la contrainte d'unicité du modèle (la route
// traduit une violation de contrainte en erreur métier propre).
export async function clotureJournee(user, tenant) {
  const etat = await etatJournee(prisma, tenant, user.id);
  if (!etat.peutCloturer) throw new HttpError(409, etat.raison, etat.code);

  const parJour = await trajetsEnAttente(prisma, tenant, user.id);
  const servicesDuJour = parJour.get(etat.dateJour);

  const anomalies = await detecterAnomalies(prisma, servicesDuJour);
  if (anomalies.length) {
    await prisma.journalAudit.create({
      data: {
        transporteurId: tenant,
        acteurId: user.id,
        action: "RAPPORT_ANOMALIE",
        entite: "RapportJournalier",
        apres: { dateJour: etat.dateJour, anomalies },
      },
    });
    throw new HttpError(
      422,
      "Une vente d'un trajet déjà clôturé a été annulée depuis : contactez votre transporteur avant de clôturer la journée.",
      "ANOMALIE_RAPPORT",
      { anomalies },
    );
  }

  const trajets = [];
  const ticketsParPrixJournee = new Map();
  for (const service of servicesDuJour) {
    const ticketsParPrix = await ticketsParPrixDuService(prisma, service.id);
    for (const ligne of ticketsParPrix) {
      const courant = ticketsParPrixJournee.get(ligne.montantGnf) ?? { montantGnf: ligne.montantGnf, tickets: 0, sousTotalGnf: 0 };
      courant.tickets += ligne.tickets;
      courant.sousTotalGnf += ligne.sousTotalGnf;
      ticketsParPrixJournee.set(ligne.montantGnf, courant);
    }
    trajets.push({
      serviceId: service.id,
      ligneNom: service.ligneNomSnapshot,
      terminus: terminusDepuisReperes(service.reperesSnapshot, service.sens),
      sens: service.sens,
      debutAt: service.debutAt.toISOString(),
      finAt: service.finAt ? service.finAt.toISOString() : null,
      ticketsParPrix,
      totalAttenduGnf: service.totalAttenduGnf,
      especesCompteesGnf: service.especesCompteesGnf,
      ecartGnf: service.ecartGnf,
    });
  }
  const dernierService = servicesDuJour.at(-1);
  const totalTickets = trajets.reduce(
    (total, trajet) => total + trajet.ticketsParPrix.reduce((somme, ligne) => somme + ligne.tickets, 0),
    0,
  );

  return prisma.$transaction(async (transaction) => {
    const created = await transaction.rapportJournalier.create({
      data: {
        transporteurId: tenant,
        receveurId: user.id,
        busId: dernierService.busId,
        dateJour: etat.dateJour,
        receveurNomSnapshot: user.nom,
        busCodeSnapshot: dernierService.busCodeSnapshot,
        nombreTrajets: servicesDuJour.length,
        totalTickets,
        totalAttenduGnf: servicesDuJour.reduce((total, service) => total + service.totalAttenduGnf, 0),
        totalEspecesCompteesGnf: servicesDuJour.reduce((total, service) => total + service.especesCompteesGnf, 0),
        totalEcartGnf: servicesDuJour.reduce((total, service) => total + service.ecartGnf, 0),
        ticketsParPrix: [...ticketsParPrixJournee.values()].sort((a, b) => a.montantGnf - b.montantGnf),
        trajets,
        clotureeParId: user.id,
      },
    });
    await transaction.service.updateMany({
      where: { id: { in: servicesDuJour.map((service) => service.id) } },
      data: { rapportJournalierId: created.id },
    });
    await writeAudit(transaction, {
      transporteurId: tenant,
      acteurId: user.id,
      action: "JOURNEE_CLOTUREE",
      entite: "RapportJournalier",
      entiteId: created.id,
      apres: { dateJour: etat.dateJour, nombreTrajets: servicesDuJour.length, totalAttenduGnf: created.totalAttenduGnf },
    });
    return created;
  });
}
