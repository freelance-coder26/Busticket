// Un service (= un trajet côté receveur) est ouvert seulement avec des ressources actives du même transporteur.
import { Router } from "express";
import { z } from "zod";
import { DEFAULT_FARE_GNF, MAX_TRONCONS_BOUTONS, OFFLINE_SESSION_MAX_DAYS } from "../config/business.js";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { closeService, compteClotureDuService, createService, terminusDepuisReperes } from "../services/services.js";
import { HttpError } from "../utils/http-error.js";
import { parsePagination } from "../utils/pagination.js";
import { idSchema, parseBody } from "../utils/validation.js";
import { auditedUpdate, receveurScope, tenantId } from "./shared.js";

const router = Router();

// Le terminus affiché (« 36 - Kaloum ») est le dernier repère en ALLER, le premier en RETOUR :
// aucune colonne dédiée, on le dérive des repères déjà enregistrés pour la ligne.
function withTerminus(ligne, sens) {
  return { ...ligne, terminus: terminusDepuisReperes(ligne.reperes, sens) };
}

router.get("/services", authenticate, authorize("services"), async (request, response) => {
  const tenant = tenantId(request);
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 100 });
  const where = {
    transporteurId: tenant,
    ...receveurScope(request),
  };
  const [total, services] = await prisma.$transaction([
    prisma.service.count({ where }),
    prisma.service.findMany({
      where,
      include: {
        bus: true,
        ligne: { include: { reperes: { orderBy: { position: "asc" } } } },
        receveur: { select: { id: true, nom: true, login: true } },
      },
      orderBy: { debutAt: "desc" },
      skip,
      take,
    }),
  ]);
  response.json({
    page,
    limite: pageSize,
    total,
    services: services.map((service) => ({
      ...service,
      ligne: withTerminus({
        ...service.ligne,
        nom: service.ligneNomSnapshot,
        reperes: service.reperesSnapshot,
      }, service.sens),
    })),
  });
});
router.post("/services", authenticate, authorize("services"), async (request, response) => {
  const input = parseBody(z.object({
    receveurId: idSchema.optional(),
    // Facultatif : seul un acteur transporteur/gestionnaire peut le fournir, un receveur ouvre un
    // trajet avec son bus déjà attribué (voir createService).
    busId: idSchema.optional(),
    ligneId: idSchema,
    appareilId: idSchema.optional(),
    sens: z.enum(["ALLER", "RETOUR"]),
  }).strict(), request.body);
  const tenant = tenantId(request);
  const service = await prisma.$transaction((transaction) => createService(transaction, request.user, tenant, input));
  response.status(201).json({ service });
});
router.patch("/services/:id", authenticate, authorize("services"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const input = parseBody(z.object({ statut: z.literal("TERMINE") }).strict(), request.body);
  const tenant = tenantId(request);
  const service = await prisma.$transaction(async (transaction) => {
    const before = await transaction.service.findFirst({
      where: {
        id,
        transporteurId: tenant,
        ...receveurScope(request),
      },
    });
    if (!before) throw new HttpError(404, "Service introuvable.", "SERVICE_INTROUVABLE");
    if (before.statut === "TERMINE") throw new HttpError(409, "Le service est déjà terminé.", "SERVICE_TERMINE");
    const after = await transaction.service.update({
      where: { id },
      data: { statut: input.statut, finAt: new Date() },
    });
    await auditedUpdate(transaction, request, "Service", id, before, after);
    return after;
  });
  response.json({ service });
});

// Écran de compte avant clôture : lecture seule, rejouable sans effet de bord (voir services/services.js).
router.get("/services/:id/compte-cloture", authenticate, authorize("services"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const tenant = tenantId(request);
  const { service, ticketsParPrix, totalAttenduGnf } = await prisma.$transaction(
    (transaction) => compteClotureDuService(transaction, request.user, tenant, id),
  );
  response.json({ service, ticketsParPrix, totalAttenduGnf });
});

// Clôture du trajet avec comptage des espèces : une seule transaction, voir services/services.js.
router.post("/services/:id/cloture", authenticate, authorize("services"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const input = parseBody(z.object({ especesCompteesGnf: z.number().int().min(0) }).strict(), request.body);
  const tenant = tenantId(request);
  const result = await prisma.$transaction((transaction) => closeService(transaction, request.user, tenant, id, input));
  response.json(result);
});

// La configuration renvoyée est figée pour le service et contient le tarif valide au début de celui-ci.
router.get("/config-service", authenticate, authorize("services"), async (request, response) => {
  const serviceId = parseBody(idSchema, request.query.serviceId);
  const tenant = tenantId(request);
  const service = await prisma.service.findFirst({
    where: {
      id: serviceId,
      transporteurId: tenant,
      ...receveurScope(request),
    },
    include: {
      bus: true,
      ligne: { include: { reperes: { orderBy: { position: "asc" } } } },
      receveur: { select: { id: true, nom: true, login: true } },
      appareil: true,
      transporteur: { select: { nom: true } },
    },
  });
  if (!service) throw new HttpError(404, "Service introuvable.", "SERVICE_INTROUVABLE");
  const tariff = await prisma.tarifTransporteur.findFirst({
    where: { transporteurId: tenant, dateEffet: { lte: service.debutAt } },
    orderBy: { dateEffet: "desc" },
  });
  response.json({
    service: {
      ...service,
      ligne: withTerminus({
        ...service.ligne,
        nom: service.ligneNomSnapshot,
        reperes: service.reperesSnapshot,
      }, service.sens),
    },
    tarif: {
      montantGnf: service.tarifUnitaireGnfSnapshot ?? tariff?.montantGnf ?? DEFAULT_FARE_GNF,
      dateEffet: tariff?.dateEffet ?? null,
    },
    sessionHorsLigneMaxJours: OFFLINE_SESSION_MAX_DAYS,
    // Nombre de boutons de prix (1 à N tronçons) à afficher sur l'écran de vente : un paramètre
    // serveur, jamais codé en dur côté client.
    maxTroncons: MAX_TRONCONS_BOUTONS,
  });
});

export default router;
