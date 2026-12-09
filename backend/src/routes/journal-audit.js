// Le journal en lecture seule permet au transporteur de contrôler les actions sensibles de son espace.
import { Router } from "express";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { parsePagination } from "../utils/pagination.js";
import { parseDateRange } from "../utils/date-range.js";
import { HttpError } from "../utils/http-error.js";
import { toCsv, toExcelXml } from "../utils/tabular-export.js";
import { tenantId } from "./shared.js";

const router = Router();

// Filtre "avancé" partagé par la liste paginée et l'export : période, action et entité exactes.
// Pas de liste fermée d'actions/entités côté serveur ni côté formulaire — elles sont ajoutées au fil
// des fonctionnalités (voir les appels à writeAudit dans services/*.js) et une liste figée ici
// dériverait silencieusement de la réalité. Le filtre reste une égalité exacte, pas une recherche.
function auditWhere(request) {
  const where = { transporteurId: tenantId(request) };
  if (typeof request.query.action === "string" && request.query.action.trim()) {
    where.action = request.query.action.trim();
  }
  if (typeof request.query.entite === "string" && request.query.entite.trim()) {
    where.entite = request.query.entite.trim();
  }
  if (request.query.du !== undefined || request.query.au !== undefined) {
    const range = parseDateRange(request.query);
    if (!range) throw new HttpError(400, "La période doit utiliser des dates AAAA-MM-JJ valides.", "PERIODE_INVALIDE");
    where.createdAt = { gte: range.start, lt: range.end };
  }
  return where;
}

router.get("/journal-audit", authenticate, authorize("audit"), async (request, response) => {
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 50 });
  const where = auditWhere(request);
  const [total, evenements] = await prisma.$transaction([
    prisma.journalAudit.count({ where }),
    prisma.journalAudit.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      // L'auteur n'était jusqu'ici jamais inclus : le frontend affichait donc toujours "—" dans la
      // colonne Auteur, quel que soit l'événement (voir AdminFeaturePages.tsx, page "audit").
      include: { acteur: { select: { id: true, nom: true } } },
    }),
  ]);
  response.json({ page, limite: pageSize, total, evenements });
});

// Même filtre que la liste, sans pagination : un export reste borné par la période/l'action/l'entité
// choisies plutôt que de charger tout l'historique d'un tenant (voir /ventes/export pour le même choix).
router.get("/journal-audit/export", authenticate, authorize("audit"), async (request, response) => {
  if (request.query.format !== "csv" && request.query.format !== "excel") {
    throw new HttpError(400, "Le format doit être csv ou excel.", "FORMAT_INVALIDE");
  }
  const where = auditWhere(request);
  const evenements = await prisma.journalAudit.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { acteur: { select: { nom: true } } },
  });
  const headers = ["Date", "Auteur", "Action", "Entité", "Identifiant entité", "Avant", "Après"];
  const rows = evenements.map((event) => [
    event.createdAt.toISOString(),
    event.acteur?.nom ?? "",
    event.action,
    event.entite,
    event.entiteId ?? "",
    event.avant ? JSON.stringify(event.avant) : "",
    event.apres ? JSON.stringify(event.apres) : "",
  ]);
  const filePrefix = `journal-audit-${new Date().toISOString().slice(0, 10)}`;
  if (request.query.format === "csv") {
    response
      .set("Content-Type", "text/csv; charset=utf-8")
      .set("Content-Disposition", `attachment; filename="${filePrefix}.csv"`)
      .send(toCsv(headers, rows));
    return;
  }
  response
    .set("Content-Type", "application/vnd.ms-excel; charset=utf-8")
    .set("Content-Disposition", `attachment; filename="${filePrefix}.xls"`)
    .send(toExcelXml(headers, rows));
});

export default router;
