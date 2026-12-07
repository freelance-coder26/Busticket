// Un nouveau tarif daté s'ajoute à l'historique et ne modifie jamais les ventes déjà enregistrées.
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { parsePagination } from "../utils/pagination.js";
import { montantSchema, parseBody } from "../utils/validation.js";
import { auditedUpdate, tenantId } from "./shared.js";

const router = Router();

router.get("/tarifs", authenticate, authorize("tarifs"), async (request, response) => {
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 100 });
  const where = { transporteurId: tenantId(request) };
  const [total, tarifs] = await prisma.$transaction([
    prisma.tarifTransporteur.count({ where }),
    prisma.tarifTransporteur.findMany({ where, orderBy: { dateEffet: "desc" }, skip, take }),
  ]);
  response.json({ page, limite: pageSize, total, tarifs });
});
router.post("/tarifs", authenticate, authorize("tarifs"), async (request, response) => {
  const input = parseBody(z.object({
    montantGnf: montantSchema,
    dateEffet: z.coerce.date(),
  }).strict(), request.body);
  const tenant = tenantId(request);
  const result = await prisma.$transaction(async (transaction) => {
    const before = await transaction.tarifTransporteur.findFirst({
      where: { transporteurId: tenant, dateEffet: { lte: input.dateEffet } },
      orderBy: { dateEffet: "desc" },
    });
    const tariff = await transaction.tarifTransporteur.create({
      data: { ...input, transporteurId: tenant, createdById: request.user.id },
    });
    await auditedUpdate(transaction, request, "TarifTransporteur", tariff.id, before, tariff);
    return tariff;
  });
  response.status(201).json({ tarif: result });
});

export default router;
