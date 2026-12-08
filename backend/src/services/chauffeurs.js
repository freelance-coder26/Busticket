// Un chauffeur n'a ni compte ni rôle : son seul état métier est son attribution de bus, garantie unique
// en base par un index partiel (voir la migration chauffeurs_attribution). Ce service applique en plus
// les règles qu'un index ne peut pas exprimer : dates, remplacement atomique, suppression des
// attributions de durée nulle, et l'audit.
import { HttpError } from "../utils/http-error.js";
import { writeAudit } from "./audit.js";
import { dateJourConakry } from "../utils/jour-conakry.js";

// Stocké en colonne DATE (sans heure) : minuit UTC, car Africa/Conakry = UTC toute l'année
// (même convention que utils/jour-conakry.js). Exportée : aussi utilisée par routes/chauffeurs.js pour
// la date de naissance, qui n'a pas de lien avec un trajet ou un fuseau mais partage le même stockage.
export function dateUniquementUtc(dateJour) {
  return new Date(`${dateJour}T00:00:00.000Z`);
}

export function aujourdhuiDateUniquement() {
  return dateUniquementUtc(dateJourConakry(new Date()));
}

async function chargerChauffeurTenant(db, tenant, chauffeurId) {
  const chauffeur = await db.chauffeur.findFirst({ where: { id: chauffeurId, transporteurId: tenant } });
  if (!chauffeur) throw new HttpError(404, "Chauffeur introuvable.", "CHAUFFEUR_INTROUVABLE");
  return chauffeur;
}

async function attributionEnCoursDuBus(db, busId) {
  return db.attributionChauffeur.findFirst({
    where: { busId, dateFin: null },
    include: { chauffeur: { select: { id: true, nomComplet: true } } },
  });
}

async function attributionEnCoursDuChauffeur(db, chauffeurId) {
  return db.attributionChauffeur.findFirst({
    where: { chauffeurId, dateFin: null },
    include: { bus: { select: { id: true, code: true, nom: true } } },
  });
}

// Clôture l'attribution, ou la supprime si elle a commencé le jour même de sa fin (durée nulle) :
// une ligne d'historique qui ne couvre aucun jour n'a pas de sens à conserver.
async function cloturerOuSupprimer(transaction, attribution, dateFinExclusive) {
  if (attribution.dateDebut.getTime() === dateFinExclusive.getTime()) {
    await transaction.attributionChauffeur.delete({ where: { id: attribution.id } });
    return;
  }
  await transaction.attributionChauffeur.update({
    where: { id: attribution.id },
    data: { dateFin: dateFinExclusive },
  });
}

// Désactivation d'un bus (routes/bus.js) : le chauffeur en poste devient « Sans bus ». Pas d'effet si
// le bus n'a pas de chauffeur en cours.
export async function cloturerAttributionDuBus(transaction, busId, dateFinExclusive = aujourdhuiDateUniquement()) {
  const attribution = await attributionEnCoursDuBus(transaction, busId);
  if (attribution) await cloturerOuSupprimer(transaction, attribution, dateFinExclusive);
}

// Désactivation d'un chauffeur (routes/chauffeurs.js) : clôture son attribution en cours, le bus
// redevient disponible pour un autre chauffeur.
export async function cloturerAttributionDuChauffeur(transaction, chauffeurId, dateFinExclusive = aujourdhuiDateUniquement()) {
  const attribution = await attributionEnCoursDuChauffeur(transaction, chauffeurId);
  if (attribution) await cloturerOuSupprimer(transaction, attribution, dateFinExclusive);
}

// Attribue (ou remplace) le bus d'un chauffeur. `transaction` doit être une transaction Prisma : la
// lecture des deux attributions en cours et leur clôture éventuelle doivent voir un état cohérent, sans
// qu'une autre requête ne s'intercale entre le contrôle de conflit et l'écriture.
export async function attribuerChauffeur(transaction, request, tenant, chauffeurId, input) {
  const chauffeur = await chargerChauffeurTenant(transaction, tenant, chauffeurId);
  if (!chauffeur.actif) {
    throw new HttpError(400, "Un chauffeur inactif ne peut pas être attribué à un bus.", "CHAUFFEUR_INACTIF");
  }
  const bus = await transaction.bus.findFirst({ where: { id: input.busId, transporteurId: tenant, actif: true } });
  if (!bus) throw new HttpError(400, "Le bus attribué est introuvable ou inactif.", "BUS_INVALIDE");

  const dateDebutStr = input.dateDebut ?? dateJourConakry(new Date());
  const dateDebut = dateUniquementUtc(dateDebutStr);
  if (dateDebut.getTime() > aujourdhuiDateUniquement().getTime()) {
    throw new HttpError(400, "La date de début ne peut pas être dans le futur.", "DATE_FUTURE_INVALIDE");
  }

  const attributionBus = await attributionEnCoursDuBus(transaction, bus.id);
  const attributionChauffeur = await attributionEnCoursDuChauffeur(transaction, chauffeur.id);

  // Déjà exactement dans cette configuration : rien à faire (appel idempotent). La forme renvoyée
  // reste identique à celle du chemin de création ci-dessous (chauffeur + bus inclus dans les deux cas).
  if (attributionBus?.chauffeurId === chauffeur.id && attributionChauffeur?.busId === bus.id) {
    return { ...attributionBus, bus: { id: bus.id, code: bus.code, nom: bus.nom } };
  }

  const enConflit = Boolean(attributionBus) || Boolean(attributionChauffeur);
  if (enConflit && !input.confirmerRemplacement) {
    throw new HttpError(409, "Ce bus ou ce chauffeur est déjà attribué ailleurs.", "ATTRIBUTION_CONFLIT", {
      chauffeurActuelDuBus: attributionBus ? attributionBus.chauffeur : null,
      busActuelDuChauffeur: attributionChauffeur ? attributionChauffeur.bus : null,
    });
  }

  if (attributionBus) await cloturerOuSupprimer(transaction, attributionBus, dateDebut);
  if (attributionChauffeur) await cloturerOuSupprimer(transaction, attributionChauffeur, dateDebut);

  const created = await transaction.attributionChauffeur.create({
    data: { chauffeurId: chauffeur.id, busId: bus.id, dateDebut },
  });
  await writeAudit(transaction, {
    transporteurId: tenant,
    acteurId: request.user.id,
    action: "CHAUFFEUR_ATTRIBUE",
    entite: "AttributionChauffeur",
    entiteId: created.id,
    avant: {
      busPrecedent: attributionChauffeur?.bus.code ?? null,
      chauffeurPrecedent: attributionBus?.chauffeur.nomComplet ?? null,
    },
    apres: { chauffeurId: chauffeur.id, busId: bus.id, dateDebut: dateDebutStr },
  });
  return {
    ...created,
    chauffeur: { id: chauffeur.id, nomComplet: chauffeur.nomComplet },
    bus: { id: bus.id, code: bus.code, nom: bus.nom },
  };
}

// « Retirer du bus » : clôture sans remplacement. Erreur explicite si le chauffeur n'a déjà aucun bus,
// pour éviter un double appui silencieux.
export async function retirerChauffeurDuBus(transaction, request, tenant, chauffeurId) {
  const chauffeur = await chargerChauffeurTenant(transaction, tenant, chauffeurId);
  const attribution = await attributionEnCoursDuChauffeur(transaction, chauffeur.id);
  if (!attribution) throw new HttpError(409, "Ce chauffeur n'est déjà attribué à aucun bus.", "CHAUFFEUR_SANS_BUS");
  await cloturerOuSupprimer(transaction, attribution, aujourdhuiDateUniquement());
  await writeAudit(transaction, {
    transporteurId: tenant,
    acteurId: request.user.id,
    action: "CHAUFFEUR_RETIRE",
    entite: "AttributionChauffeur",
    entiteId: attribution.id,
    avant: { busId: attribution.busId },
    apres: null,
  });
}
