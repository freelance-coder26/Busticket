// Un chauffeur n'a pas de compte : cette route gère uniquement sa fiche et son attribution de bus
// (voir services/chauffeurs.js pour les règles de remplacement, de dates et l'audit).
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { attribuerChauffeur, cloturerAttributionDuChauffeur, dateUniquementUtc, retirerChauffeurDuBus } from "../services/chauffeurs.js";
import { HttpError } from "../utils/http-error.js";
import { parsePagination } from "../utils/pagination.js";
import {
  adresseSchema, dateJourSchema, dateNaissanceSchema, idSchema, nomSchema, numeroPermisSchema, parseBody, telephoneGuineenSchema,
} from "../utils/validation.js";
import { auditedUpdate, tenantId } from "./shared.js";

const router = Router();

const SELECT_BUS = { id: true, code: true, nom: true };

// « En poste »/« Sans bus »/« Inactif » sont calculés, jamais stockés (section 2 du cahier des charges) :
// la seule source de vérité est `actif` et l'éventuelle attribution en cours (dateFin IS NULL).
function statutChauffeur(chauffeur) {
  if (!chauffeur.actif) return "INACTIF";
  return chauffeur.attributions.length ? "EN_POSTE" : "SANS_BUS";
}

function serialize(chauffeur) {
  const attribution = chauffeur.attributions[0] ?? null;
  return {
    id: chauffeur.id,
    nomComplet: chauffeur.nomComplet,
    telephone: chauffeur.telephone,
    matricule: chauffeur.matricule,
    adresse: chauffeur.adresse,
    dateNaissance: chauffeur.dateNaissance ? chauffeur.dateNaissance.toISOString().slice(0, 10) : null,
    numeroPermis: chauffeur.numeroPermis,
    actif: chauffeur.actif,
    statut: statutChauffeur(chauffeur),
    bus: attribution ? attribution.bus : null,
    depuisLe: attribution ? attribution.dateDebut.toISOString().slice(0, 10) : null,
    createdAt: chauffeur.createdAt,
  };
}

// Jamais saisi : séquentiel par transporteur, format "CH-0001" (voir le commentaire sur
// Chauffeur.matricule dans schema.prisma). `transaction` doit être celle qui écrira ensuite, pour que
// le compte lu reste cohérent avec l'insertion.
async function nextMatricule(transaction, tenant) {
  const total = await transaction.chauffeur.count({ where: { transporteurId: tenant } });
  return `CH-${String(total + 1).padStart(4, "0")}`;
}

router.get("/chauffeurs", authenticate, authorize("chauffeurs"), async (request, response) => {
  const tenant = tenantId(request);
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 100 });
  const statut = typeof request.query.statut === "string" ? request.query.statut : "tous";
  const recherche = typeof request.query.recherche === "string" ? request.query.recherche.trim() : "";

  const filtreStatut = statut === "en_poste" ? { actif: true, attributions: { some: { dateFin: null } } }
    : statut === "sans_bus" ? { actif: true, attributions: { none: { dateFin: null } } }
      : statut === "inactifs" ? { actif: false }
        : {};
  const filtreRecherche = recherche
    ? { OR: [{ nomComplet: { contains: recherche, mode: "insensitive" } }, { telephone: { contains: recherche } }] }
    : {};
  const where = { transporteurId: tenant, ...filtreStatut, ...filtreRecherche };
  const inclusionAttributionEnCours = {
    attributions: { where: { dateFin: null }, include: { bus: { select: SELECT_BUS } } },
  };

  // Les 4 compteurs de filtre (section 4 : « Tous 26 », « En poste 24 »…) tiennent compte de la
  // recherche en cours mais jamais du filtre de statut lui-même, pour rester stables pendant qu'on
  // bascule d'un onglet de filtre à l'autre.
  const [total, chauffeurs, tous, enPoste, sansBus, inactifs] = await prisma.$transaction([
    prisma.chauffeur.count({ where }),
    prisma.chauffeur.findMany({ where, include: inclusionAttributionEnCours, orderBy: { nomComplet: "asc" }, skip, take }),
    prisma.chauffeur.count({ where: { transporteurId: tenant, ...filtreRecherche } }),
    prisma.chauffeur.count({ where: { transporteurId: tenant, actif: true, attributions: { some: { dateFin: null } }, ...filtreRecherche } }),
    prisma.chauffeur.count({ where: { transporteurId: tenant, actif: true, attributions: { none: { dateFin: null } }, ...filtreRecherche } }),
    prisma.chauffeur.count({ where: { transporteurId: tenant, actif: false, ...filtreRecherche } }),
  ]);
  response.json({
    page,
    limite: pageSize,
    total,
    chauffeurs: chauffeurs.map(serialize),
    compteurs: { tous, enPoste, sansBus, inactifs },
  });
});

router.post("/chauffeurs", authenticate, authorize("chauffeurs"), async (request, response) => {
  const input = parseBody(z.object({
    nomComplet: nomSchema,
    telephone: telephoneGuineenSchema,
    adresse: adresseSchema.optional(),
    dateNaissance: dateNaissanceSchema.optional(),
    numeroPermis: numeroPermisSchema.optional(),
  }).strict(), request.body);
  const { dateNaissance, ...reste } = input;
  const tenant = tenantId(request);
  const chauffeur = await prisma.$transaction(async (transaction) => {
    const matricule = await nextMatricule(transaction, tenant);
    const created = await transaction.chauffeur.create({
      data: { ...reste, ...(dateNaissance ? { dateNaissance: dateUniquementUtc(dateNaissance) } : {}), matricule, transporteurId: tenant },
    });
    await auditedUpdate(transaction, request, "Chauffeur", created.id, null, created);
    return created;
  });
  response.status(201).json({ chauffeur: serialize({ ...chauffeur, attributions: [] }) });
});

router.patch("/chauffeurs/:id", authenticate, authorize("chauffeurs"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const input = parseBody(z.object({
    nomComplet: nomSchema.optional(),
    telephone: telephoneGuineenSchema.optional(),
    adresse: adresseSchema.nullable().optional(),
    dateNaissance: dateNaissanceSchema.nullable().optional(),
    numeroPermis: numeroPermisSchema.nullable().optional(),
    actif: z.boolean().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0), request.body);
  const { dateNaissance, ...reste } = input;
  const data = "dateNaissance" in input ? { ...reste, dateNaissance: dateNaissance ? dateUniquementUtc(dateNaissance) : null } : reste;
  const tenant = tenantId(request);
  const updated = await prisma.$transaction(async (transaction) => {
    const before = await transaction.chauffeur.findFirst({ where: { id, transporteurId: tenant } });
    if (!before) throw new HttpError(404, "Chauffeur introuvable.", "CHAUFFEUR_INTROUVABLE");
    const after = await transaction.chauffeur.update({ where: { id }, data });
    // Désactiver un chauffeur clôture son attribution en cours (section 2 : il devient « Sans bus »
    // avant de devenir « Inactif », le bus redevient immédiatement disponible).
    if (input.actif === false && before.actif) {
      await cloturerAttributionDuChauffeur(transaction, id);
    }
    await auditedUpdate(transaction, request, "Chauffeur", id, before, after);
    return after;
  });
  const attribution = await prisma.attributionChauffeur.findFirst({
    where: { chauffeurId: id, dateFin: null },
    include: { bus: { select: SELECT_BUS } },
  });
  response.json({ chauffeur: serialize({ ...updated, attributions: attribution ? [attribution] : [] }) });
});

// Attribution ou remplacement : en cas de conflit (bus déjà conduit, ou chauffeur déjà sur un autre
// bus), répond 409 avec de quoi afficher la confirmation avant/après ; le client rappelle avec
// confirmerRemplacement=true pour l'exécuter.
router.post("/chauffeurs/:id/attribution", authenticate, authorize("chauffeurs"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const input = parseBody(z.object({
    busId: idSchema,
    dateDebut: dateJourSchema.optional(),
    confirmerRemplacement: z.boolean().optional(),
  }).strict(), request.body);
  const tenant = tenantId(request);
  const attribution = await prisma.$transaction(
    (transaction) => attribuerChauffeur(transaction, request, tenant, id, input),
  );
  response.status(201).json({ attribution });
});

router.delete("/chauffeurs/:id/attribution", authenticate, authorize("chauffeurs"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const tenant = tenantId(request);
  await prisma.$transaction((transaction) => retirerChauffeurDuBus(transaction, request, tenant, id));
  response.status(204).end();
});

export default router;
