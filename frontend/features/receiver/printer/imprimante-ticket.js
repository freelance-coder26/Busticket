/**
 * Interface ImprimanteTicket : un seul point d'entrée pour transformer un ticket (construireTicket.js)
 * en octets à envoyer à l'imprimante Bluetooth, quel que soit le mode choisi. Le transport (recherche,
 * connexion, écriture) reste dans printer-service.js et ne change jamais selon le mode.
 *
 * Mode par défaut RASTER : image 1 bit, identique à l'aperçu écran, insensible aux accents.
 * Mode TEXTE : conservé pour un réglage futur (imprimantes très anciennes, débogage) ; le QR y est
 * dégradé en texte brut puisqu'un QR ne se dessine pas en ASCII.
 */
import { buildTicketBytes } from "./escpos.js";
import { construireOctetsRaster } from "./raster-ticket.js";

export const MODES_IMPRESSION_TICKET = Object.freeze({ RASTER: "RASTER", TEXTE: "TEXTE" });

/**
 * @param {ReturnType<import("../ticket/construireTicket.js").construireTicket>} ticket
 * @param {{ mode?: "RASTER" | "TEXTE", widthMm?: 58 | 80, logoImage?: CanvasImageSource }} [options]
 * @returns {Uint8Array}
 */
export function construireOctetsImpression(ticket, options = {}) {
  const { mode = MODES_IMPRESSION_TICKET.RASTER, ...reste } = options;
  if (mode === MODES_IMPRESSION_TICKET.TEXTE) return buildTicketBytes(ticket, reste);
  if (mode === MODES_IMPRESSION_TICKET.RASTER) return construireOctetsRaster(ticket, reste);
  throw new Error(`Mode d'impression inconnu : ${mode}.`);
}
