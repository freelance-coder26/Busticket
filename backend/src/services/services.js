// Un service est ouvert seulement avec des ressources actives du même transporteur ; sur le même modèle que
// synchronizeSale (services/sales.js), une fonction pure reçoit une transaction déjà ouverte et un input validé.
import { DEFAULT_FARE_GNF } from "../config/business.js";
import { HttpError } from "../utils/http-error.js";
import { writeAudit } from "./audit.js";

export async function createService(transaction, user, tenant, input) {
  const receiverId = user.role === "RECEVEUR" ? user.id : input.receveurId;
  if (!receiverId) throw new HttpError(400, "Le receveur du service est obligatoire.", "RECEVEUR_REQUIS");

  const [bus, line, receiver, device] = await Promise.all([
    transaction.bus.findFirst({ where: { id: input.busId, transporteurId: tenant, actif: true } }),
    transaction.ligne.findFirst({
      where: { id: input.ligneId, transporteurId: tenant, actif: true },
      include: { reperes: { orderBy: { position: "asc" } } },
    }),
    transaction.utilisateur.findFirst({ where: { id: receiverId, transporteurId: tenant, role: "RECEVEUR", actif: true } }),
    input.appareilId
      ? transaction.appareil.findFirst({
        where: {
          id: input.appareilId,
          transporteurId: tenant,
          actif: true,
          OR: [{ receveurId: null }, { receveurId: receiverId }],
        },
      })
      : Promise.resolve(null),
  ]);
  if (!bus || !line || !receiver || (input.appareilId && !device)) {
    throw new HttpError(400, "Bus, ligne, receveur ou appareil invalide pour ce transporteur.", "CONFIG_SERVICE_INVALIDE");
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
