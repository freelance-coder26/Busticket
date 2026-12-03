// Les bus portent un code unique par tenant et restent conservés dès qu'un service les référence.
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { cloturerAttributionDuBus } from "../services/chauffeurs.js";
import { HttpError } from "../utils/http-error.js";
import { parsePagination } from "../utils/pagination.js";
import { idSchema, montantSchema, nomSchema, parseBody } from "../utils/validation.js";
import { auditedUpdate, tenantId } from "./shared.js";

const router = Router();

// Le chauffeur actuel est affiché en lecture seule sur la liste des bus (section 3 du cahier des
// charges : « Changer de chauffeur » appelle le même endpoint d'attribution que la page Équipe).
function withChauffeurActuel(bus) {
  const attribution = bus.attributionsChauffeur[0];
  const { attributionsChauffeur, ...rest } = bus;
  return {
    ...rest,
    chauffeurActuel: attribution ? { id: attribution.chauffeur.id, nomComplet: attribution.chauffeur.nomComplet } : null,
  };
}
const INCLUSION_CHAUFFEUR_ACTUEL = {
  attributionsChauffeur: { where: { dateFin: null }, include: { chauffeur: { select: { id: true, nomComplet: true } } } },
};

router.get("/bus", authenticate, authorize("bus"), async (request, response) => {
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 100 });
  const where = { transporteurId: tenantId(request) };
  const [total, bus] = await prisma.$transaction([
    prisma.bus.count({ where }),
    prisma.bus.findMany({ where, include: INCLUSION_CHAUFFEUR_ACTUEL, orderBy: { code: "asc" }, skip, take }),
  ]);
  response.json({ page, limite: pageSize, total, bus: bus.map(withChauffeurActuel) });
});
router.post("/bus", authenticate, authorize("bus"), async (request, response) => {
  const input = parseBody(z.object({
    code: z.string().trim().min(1).max(40),
    nom: nomSchema,
    versementAttenduGnf: montantSchema.nullable().optional(),
  }).strict(), request.body);
  const tenant = tenantId(request);
  const bus = await prisma.$transaction(async (transaction) => {
    const created = await transaction.bus.create({ data: { transporteurId: tenant, ...input } });
    await auditedUpdate(transaction, request, "Bus", created.id, null, created);
    return created;
  });
  response.status(201).json({ bus: { ...bus, chauffeurActuel: null } });
});
router.patch("/bus/:id", authenticate, authorize("bus"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const input = parseBody(z.object({
    code: z.string().trim().min(1).max(40).optional(),
    nom: nomSchema.optional(),
    actif: z.boolean().optional(),
    versementAttenduGnf: montantSchema.nullable().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0), request.body);
  const tenant = tenantId(request);
  const result = await prisma.$transaction(async (transaction) => {
    const before = await transaction.bus.findFirst({ where: { id, transporteurId: tenant } });
    if (!before) throw new HttpError(404, "Bus introuvable.", "BUS_INTROUVABLE");
    const after = await transaction.bus.update({ where: { id }, data: input });
    // Désactiver un bus clôture aussi l'attribution en cours de son chauffeur (section 2) : il
    // devient « Sans bus », sans attendre une action séparée sur sa fiche.
    if (input.actif === false && before.actif) {
      await cloturerAttributionDuBus(transaction, id);
    }
    await auditedUpdate(transaction, request, "Bus", id, before, after);
    return after;
  });
  const attribution = await prisma.attributionChauffeur.findFirst({
    where: { busId: id, dateFin: null },
    include: { chauffeur: { select: { id: true, nomComplet: true } } },
  });
  response.json({
    bus: { ...result, chauffeurActuel: attribution ? attribution.chauffeur : null },
  });
});
router.delete("/bus/:id", authenticate, authorize("bus"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const tenant = tenantId(request);
  await prisma.$transaction(async (transaction) => {
    const bus = await transaction.bus.findFirst({ where: { id, transporteurId: tenant } });
    if (!bus) throw new HttpError(404, "Bus introuvable.", "BUS_INTROUVABLE");
    if (await transaction.service.count({ where: { transporteurId: tenant, busId: id } })) {
      throw new HttpError(409, "Un bus ayant des services ne peut pas être supprimé.", "BUS_AVEC_SERVICES");
    }
    await transaction.bus.delete({ where: { id } });
    await auditedUpdate(transaction, request, "Bus", id, bus, null);
  });
  response.status(204).end();
});

export default router;
