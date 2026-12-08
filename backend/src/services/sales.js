// Le serveur recalcule chaque vente avec le tarif enregistré et le nombre de tronçons choisi sur le
// bouton de prix, jamais avec le total envoyé par le client.
import { calculateFareByTroncons } from "../../../shared/fare.js";
import { CLOCK_SKEW_WARNING_MS, DEFAULT_FARE_GNF, MAX_TRONCONS_BOUTONS } from "../config/business.js";
import { HttpError } from "../utils/http-error.js";
import { writeAudit } from "./audit.js";

// Format imposé au numéro de ticket : {codeBus}-{préfixe de l'appareil}-{AAAAMMJJ}-{compteur sur 4
// chiffres}. Le compteur n'est qu'une source de vérité locale à l'appareil hors ligne (voir
// sqlite-receiver-store.js) : sans le préfixe propre à chaque appareil (Appareil.prefixeTicket,
// unique par transporteur), deux appareils utilisés le même jour sur le même bus — remplacement en
// cours de trajet, trajets successifs confiés à des appareils différents — généreraient le même
// numéro et l'un des deux tickets serait rejeté comme doublon à la synchronisation.
const SUFFIXE_TICKET_REGEX = /^(\d{8})-(\d{4})$/;

// Une répétition n'est idempotente que si le UUID représente exactement la même vente. Le compteur
// de réimpressions (duplicataCount) est volontairement exclu de la comparaison : c'est un compteur
// informatif qui peut légitimement évoluer entre deux synchronisations de la même vente.
export function matchesSale(existing, user, input) {
  return (
    existing.receveurId === user.id &&
    existing.appareilId === input.appareilId &&
    existing.serviceId === input.serviceId &&
    existing.numeroTicket === input.numeroTicket &&
    existing.troncons === input.troncons &&
    existing.prixUnitaireGnf === input.prixUnitaireGnf &&
    existing.montantGnf === input.montantGnf &&
    existing.vendueAtClient.getTime() === input.vendueAtClient.getTime()
  );
}

// Reporte sans échouer le compteur de réimpressions le plus élevé connu : une réimpression ne doit
// jamais faire échouer ni dupliquer la synchronisation de la vente d'origine.
async function reportDuplicataCount(transaction, venteId, currentCount, inputCount) {
  if (typeof inputCount !== "number" || inputCount <= currentCount) return;
  await transaction.vente.update({ where: { id: venteId }, data: { duplicataCount: inputCount } });
}

export async function synchronizeSale(transaction, user, input) {
  const existing = await transaction.vente.findFirst({
    where: { transporteurId: user.transporteurId, clientVenteId: input.clientVenteId },
  });
  if (existing) {
    if (!matchesSale(existing, user, input)) {
      throw new HttpError(409, "Cet identifiant client est déjà associé à une autre vente.", "UUID_CLIENT_CONFLIT");
    }
    await reportDuplicataCount(transaction, existing.id, existing.duplicataCount, input.duplicataCount);
    return { statut: "DEJA_RECUE", venteId: existing.id, numeroTicket: existing.numeroTicket };
  }

  const service = await transaction.service.findFirst({
    where: {
      id: input.serviceId,
      transporteurId: user.transporteurId,
      receveurId: user.id,
    },
  });
  if (!service) throw new HttpError(422, "Service introuvable pour ce receveur.", "SERVICE_INVALIDE");
  if (service.statut !== "OUVERT") {
    throw new HttpError(422, "Ce trajet est clôturé : la vente ne peut pas être enregistrée.", "TRAJET_CLOTURE");
  }

  const device = await transaction.appareil.findFirst({
    where: {
      id: input.appareilId,
      transporteurId: user.transporteurId,
      ...(service.appareilId === input.appareilId
        ? {}
        : { actif: true, OR: [{ receveurId: null }, { receveurId: user.id }] }),
    },
  });
  if (!device) throw new HttpError(422, "Appareil inactif ou non attribué au transporteur.", "APPAREIL_INVALIDE");
  if (service.appareilId && service.appareilId !== input.appareilId) {
    throw new HttpError(422, "L'appareil ne correspond pas à celui du service.", "APPAREIL_INVALIDE");
  }

  const fare = service.tarifUnitaireGnfSnapshot === null || service.tarifUnitaireGnfSnapshot === undefined
    ? await transaction.tarifTransporteur.findFirst({
      where: { transporteurId: user.transporteurId, dateEffet: { lte: service.debutAt } },
      orderBy: { dateEffet: "desc" },
    })
    : null;
  const unitFareGnf = service.tarifUnitaireGnfSnapshot ?? fare?.montantGnf ?? DEFAULT_FARE_GNF;
  const calculated = calculateFareByTroncons({
    troncons: input.troncons,
    unitFareGnf,
    maxTroncons: MAX_TRONCONS_BOUTONS,
  });

  if (
    input.prixUnitaireGnf !== calculated.unitFareGnf ||
    input.montantGnf !== calculated.amountGnf
  ) {
    throw new HttpError(422, "Le tarif envoyé ne correspond pas au calcul serveur.", "TARIF_INCOHERENT");
  }

  const prefixeAttendu = `${service.busCodeSnapshot}-${device.prefixeTicket}-`;
  if (
    !input.numeroTicket.startsWith(prefixeAttendu) ||
    !SUFFIXE_TICKET_REGEX.test(input.numeroTicket.slice(prefixeAttendu.length))
  ) {
    throw new HttpError(422, "Le numéro de ticket ne correspond pas au bus et à l'appareil de ce trajet.", "TICKET_INVALIDE");
  }

  const sale = await transaction.vente.create({
    data: {
      transporteurId: user.transporteurId,
      clientVenteId: input.clientVenteId,
      numeroTicket: input.numeroTicket,
      ligneNom: service.ligneNomSnapshot,
      busCode: service.busCodeSnapshot,
      receveurNom: user.nom,
      serviceId: service.id,
      receveurId: user.id,
      appareilId: device.id,
      sens: service.sens,
      troncons: calculated.segments,
      prixUnitaireGnf: calculated.unitFareGnf,
      montantGnf: calculated.amountGnf,
      vendueAtClient: input.vendueAtClient,
      duplicataCount: input.duplicataCount ?? 0,
    },
  });
  const receivedAt = new Date();
  const clockDifferenceMs = Math.abs(receivedAt.getTime() - input.vendueAtClient.getTime());

  await writeAudit(transaction, {
    transporteurId: user.transporteurId,
    acteurId: user.id,
    action: "VENTE_SYNCHRONISEE",
    entite: "Vente",
    entiteId: sale.id,
    apres: { clientVenteId: sale.clientVenteId, numeroTicket: sale.numeroTicket, montantGnf: sale.montantGnf },
  });

  return {
    statut: "ACCEPTEE",
    venteId: sale.id,
    numeroTicket: sale.numeroTicket,
    montantGnf: sale.montantGnf,
    recueAtServeur: receivedAt.toISOString(),
    ecartHorlogeMs: clockDifferenceMs,
    ecartHorlogeImportant: clockDifferenceMs > CLOCK_SKEW_WARNING_MS,
  };
}
