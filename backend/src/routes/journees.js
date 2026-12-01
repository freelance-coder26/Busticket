// Rapports journaliers : une fois clôturée, une journée est un instantané figé (voir
// services/journees.js) — ces routes ne font plus que lire ce qui a été écrit à la clôture, sauf
// POST /journees/cloture qui est l'action de clôture elle-même.
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { clotureJournee, etatJournee } from "../services/journees.js";
import { HttpError } from "../utils/http-error.js";
import { idSchema, parseBody } from "../utils/validation.js";
import { parsePagination } from "../utils/pagination.js";
import { tenantId } from "./shared.js";

const router = Router();

function receiverScope(request) {
  if (request.user.role === "RECEVEUR") return request.user.id;
  if (request.query.receveurId) return parseBody(idSchema, request.query.receveurId);
  return undefined;
}

// Dit si CE receveur peut clôturer sa journée maintenant (aucun trajet ouvert, au moins un trajet
// clôturé pas encore reporté) : l'écran receveur active ou désactive le bouton à partir de cette lecture.
router.get("/journees/etat", authenticate, authorize("journees"), async (request, response) => {
  if (request.user.role !== "RECEVEUR") {
    throw new HttpError(400, "L'état de clôture de journée n'existe que pour un receveur.", "RECEVEUR_REQUIS");
  }
  const tenant = tenantId(request);
  const etat = await etatJournee(prisma, tenant, request.user.id);
  response.json(etat);
});

router.post("/journees/cloture", authenticate, authorize("journees"), async (request, response) => {
  if (request.user.role !== "RECEVEUR") {
    throw new HttpError(403, "Seul un receveur peut clôturer sa journée.", "DROITS_INSUFFISANTS");
  }
  parseBody(z.object({}).strict(), request.body ?? {});
  const tenant = tenantId(request);
  try {
    const rapport = await clotureJournee(request.user, tenant);
    response.status(201).json({ rapport });
  } catch (error) {
    // Deux clôtures concurrentes de la même journée se télescopent sur la contrainte d'unicité plutôt
    // que sur notre propre vérification « a-t-on déjà un trajet non reporté ? » : on la traduit ici.
    if (error.code === "P2002") {
      throw new HttpError(409, "Cette journée est déjà clôturée.", "JOURNEE_DEJA_CLOTUREE");
    }
    throw error;
  }
});

router.get("/journees", authenticate, authorize("journees"), async (request, response) => {
  const tenant = tenantId(request);
  const receveurId = receiverScope(request);
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 31 });
  const where = {
    transporteurId: tenant,
    ...(receveurId ? { receveurId } : {}),
    ...(request.query.busId ? { busId: parseBody(idSchema, request.query.busId) } : {}),
    ...(request.query.dateJour ? { dateJour: request.query.dateJour } : {}),
  };
  const [total, rapports] = await prisma.$transaction([
    prisma.rapportJournalier.count({ where }),
    prisma.rapportJournalier.findMany({
      where,
      orderBy: { dateJour: "desc" },
      skip,
      take,
      select: {
        id: true, dateJour: true, busCodeSnapshot: true, receveurNomSnapshot: true,
        nombreTrajets: true, totalTickets: true, totalAttenduGnf: true, totalEspecesCompteesGnf: true,
        totalEcartGnf: true, clotureeAt: true,
      },
    }),
  ]);
  response.json({ page, limite: pageSize, total, rapports });
});

router.get("/journees/:id", authenticate, authorize("journees"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const tenant = tenantId(request);
  const receveurId = receiverScope(request);
  const rapport = await prisma.rapportJournalier.findFirst({
    where: { id, transporteurId: tenant, ...(receveurId ? { receveurId } : {}) },
  });
  if (!rapport) throw new HttpError(404, "Rapport journalier introuvable.", "RAPPORT_INTROUVABLE");
  response.json({ rapport });
});

export default router;
