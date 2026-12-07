// Les regroupements utilisent les instantanés de vente afin qu'un changement de ligne ou de bus ne réécrive pas le passé.
import { Router } from "express";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { HttpError } from "../utils/http-error.js";
import { parseDateRange } from "../utils/date-range.js";
import { SERVICE_SILENT_THRESHOLD_MINUTES } from "../config/business.js";

const router = Router();

// Les regroupements par bus, ligne et receveur sont poussés en SQL (groupBy) plutôt que chargés puis sommés en JS.
function groupedFromAggregate(groups, keyField) {
  return groups
    .map((group) => ({ cle: group[keyField], tickets: group._count, recettesGnf: group._sum.montantGnf ?? 0 }))
    .sort((left, right) => String(left.cle).localeCompare(String(right.cle)));
}

// L'accès au rapport reste tenant-scopé et les contrôleurs n'obtiennent que la lecture.
router.get("/rapports", authenticate, authorize("rapports"), async (request, response) => {
  if (!request.user.transporteurId) throw new HttpError(403, "Cette opération exige un compte transporteur.", "TENANT_REQUIS");
  const range = parseDateRange(request.query, { defaultToToday: true });
  if (!range) throw new HttpError(400, "La période doit utiliser des dates AAAA-MM-JJ valides.", "PERIODE_INVALIDE");
  const { from, to, start, end } = range;
  const tenant = request.user.transporteurId;
  const activeSalesWhere = {
    transporteurId: tenant,
    vendueAtClient: { gte: start, lt: end },
    annulation: null,
  };

  // La période précédente a la même durée, immédiatement avant la période choisie, pour calculer une tendance comparable.
  const previousEnd = start;
  const previousStart = new Date(start.getTime() - (end.getTime() - start.getTime()));
  const previousSalesWhere = {
    transporteurId: tenant,
    vendueAtClient: { gte: previousStart, lt: previousEnd },
    annulation: null,
  };

  const [totals, busGroups, lineGroups, receiverGroups, serviceGroups, dailyGroups, cancellations, previousTotals] = await prisma.$transaction([
    prisma.vente.aggregate({ where: activeSalesWhere, _sum: { montantGnf: true }, _count: true }),
    prisma.vente.groupBy({ by: ["busCode"], where: activeSalesWhere, _sum: { montantGnf: true }, _count: true }),
    prisma.vente.groupBy({ by: ["ligneNom"], where: activeSalesWhere, _sum: { montantGnf: true }, _count: true }),
    prisma.vente.groupBy({ by: ["receveurNom"], where: activeSalesWhere, _sum: { montantGnf: true }, _count: true }),
    // Regroupé par serviceId (jamais par busCode, mutable) pour que l'écart de caisse par bus reste
    // exact même si un bus a été renommé depuis les ventes de la période (voir expectedByBus plus bas).
    prisma.vente.groupBy({ by: ["serviceId"], where: activeSalesWhere, _sum: { montantGnf: true } }),
    // Regroupement par jour calendaire poussé en SQL (date_trunc) au lieu de charger toutes les lignes en mémoire.
    prisma.$queryRaw`
      SELECT to_char(date_trunc('day', "vendueAtClient"), 'YYYY-MM-DD') AS cle,
             COUNT(*)::int AS tickets,
             COALESCE(SUM("montantGnf"), 0)::int AS "recettesGnf"
      FROM "Vente"
      WHERE "transporteurId" = ${tenant}::uuid
        AND "vendueAtClient" >= ${start}
        AND "vendueAtClient" < ${end}
        AND NOT EXISTS (SELECT 1 FROM "Annulation" WHERE "Annulation"."venteId" = "Vente".id)
      GROUP BY 1
      ORDER BY 1
    `,
    prisma.annulation.findMany({
      where: { transporteurId: tenant, annuleeAt: { gte: start, lt: end } },
      include: { vente: { select: { receveurNom: true } } },
    }),
    prisma.vente.aggregate({ where: previousSalesWhere, _sum: { montantGnf: true }, _count: true }),
  ]);

  const groupedByBus = groupedFromAggregate(busGroups, "busCode");
  const groupedByLine = groupedFromAggregate(lineGroups, "ligneNom");
  const groupedByReceiver = groupedFromAggregate(receiverGroups, "receveurNom");
  const cancellationsByReceiver = new Map();
  for (const cancellation of cancellations) {
    const receiverName = cancellation.vente.receveurNom;
    const current = cancellationsByReceiver.get(receiverName) ?? { receveur: receiverName, annulations: 0 };
    current.annulations += 1;
    cancellationsByReceiver.set(receiverName, current);
  }

  const activeServices = await prisma.service.findMany({
    where: {
      transporteurId: tenant,
      debutAt: { gte: start, lt: end },
    },
    select: { id: true, debutAt: true, busId: true, bus: { select: { code: true, versementAttenduGnf: true } } },
  });
  const revenueByServiceId = new Map(serviceGroups.map((group) => [group.serviceId, group._sum.montantGnf ?? 0]));
  // Clé = busId (stable), jamais busCode (texte mutable par PATCH /bus) : un bus renommé pendant ou
  // après la période ne doit jamais faire disparaître ses recettes de la vue de l'autre côté de la jointure.
  const expectedByBus = new Map();
  for (const service of activeServices) {
    if (service.bus.versementAttenduGnf !== null) {
      const current = expectedByBus.get(service.busId) ?? {
        busCode: service.bus.code,
        montantJournalierGnf: service.bus.versementAttenduGnf,
        joursActifs: new Set(),
        recettesGnf: 0,
      };
      current.joursActifs.add(service.debutAt.toISOString().slice(0, 10));
      current.recettesGnf += revenueByServiceId.get(service.id) ?? 0;
      expectedByBus.set(service.busId, current);
    }
  }
  const ecartsParBus = [...expectedByBus.values()].map((expected) => {
    const versementAttenduGnf = expected.montantJournalierGnf * expected.joursActifs.size;
    const recettesGnfBus = expected.recettesGnf;
    const ecartGnf = recettesGnfBus - versementAttenduGnf;
    return {
      busCode: expected.busCode,
      versementAttenduGnf,
      recettesGnf: recettesGnfBus,
      ecartGnf,
      ecartPct: versementAttenduGnf > 0 ? Math.round((ecartGnf / versementAttenduGnf) * 100) : null,
    };
  });
  const recettesGnf = totals._sum.montantGnf ?? 0;
  const versementAttenduGnf = ecartsParBus.reduce((total, bus) => total + bus.versementAttenduGnf, 0);

  // La variation est nulle (plutôt que fausse à 0% ou 100%) quand la période précédente n'a aucune activité de référence.
  const previousRecettesGnf = previousTotals._sum.montantGnf ?? 0;
  const previousTickets = previousTotals._count;
  const recettesVariationPct = previousRecettesGnf > 0
    ? Math.round(((recettesGnf - previousRecettesGnf) / previousRecettesGnf) * 100)
    : null;
  const ticketsVariationPct = previousTickets > 0
    ? Math.round(((totals._count - previousTickets) / previousTickets) * 100)
    : null;

  // Les services actifs sont indépendants de la période choisie : c'est toujours l'état présent de la flotte.
  const openServices = await prisma.service.findMany({
    where: { transporteurId: tenant, statut: "OUVERT" },
    select: {
      id: true,
      debutAt: true,
      busCodeSnapshot: true,
      ligneNomSnapshot: true,
      receveur: { select: { nom: true } },
    },
  });
  const lastSaleByService = await prisma.vente.groupBy({
    by: ["serviceId"],
    where: { serviceId: { in: openServices.map((service) => service.id) } },
    _max: { recueAtServeur: true },
  });
  const lastSaleAtByService = new Map(lastSaleByService.map((row) => [row.serviceId, row._max.recueAtServeur]));
  const now = Date.now();
  const servicesActifs = openServices.map((service) => {
    const derniereVenteAt = lastSaleAtByService.get(service.id) ?? null;
    const referenceAt = derniereVenteAt ?? service.debutAt;
    const minutesDepuisDerniereVente = Math.floor((now - referenceAt.getTime()) / 60_000);
    return {
      busCode: service.busCodeSnapshot,
      ligneNom: service.ligneNomSnapshot,
      receveur: service.receveur.nom,
      debutAt: service.debutAt.toISOString(),
      derniereVenteAt: derniereVenteAt ? derniereVenteAt.toISOString() : null,
      minutesDepuisDerniereVente,
      silencieux: minutesDepuisDerniereVente >= SERVICE_SILENT_THRESHOLD_MINUTES,
    };
  }).sort((left, right) => right.minutesDepuisDerniereVente - left.minutesDepuisDerniereVente);

  response.json({
    periode: { du: from, au: to },
    total: {
      tickets: totals._count,
      recettesGnf,
      ventesAnnulees: cancellations.length,
      versementAttenduGnf,
      ecartGnf: recettesGnf - versementAttenduGnf,
      recettesVariationPct,
      ticketsVariationPct,
    },
    parJour: dailyGroups,
    parBus: groupedByBus,
    parLigne: groupedByLine,
    parReceveur: groupedByReceiver,
    ecartsParBus,
    annulationsParReceveur: [...cancellationsByReceiver.values()],
    servicesActifs,
  });
});

export default router;
