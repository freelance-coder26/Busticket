/**
 * Mode d'impression par défaut (voir imprimante-ticket.js) : le ticket est dessiné sur un canevas
 * hors écran avec exactement le même code que l'aperçu (ticket/dessiner.js), puis rastérisé en
 * image 1 bit (noir/blanc pur, sans gris) et envoyé en ESC/POS raster (GS v 0). Cela évite tout
 * problème d'accents français : on envoie des pixels, jamais du texte interprété par l'imprimante.
 */
import { LARGEUR_TOTALE_POINTS } from "../ticket/construireTicket.js";
import { dessinerTicket } from "../ticket/dessiner.js";
import { construireMatriceQr } from "../ticket/qr.js";

const HAUTEUR_MAX_ESTIMEE_POINTS = 1200;
const SEUIL_NOIR = 128; // luminance 0-255 ; en dessous : noir. Pas de demi-teintes (cahier des charges).

function creerCanvasHorsEcran(largeur, hauteur) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(largeur, hauteur);
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = largeur;
    canvas.height = hauteur;
    return canvas;
  }
  throw new Error("Aucun canevas disponible dans cet environnement pour rastériser le ticket.");
}

function fondBlanc(ctx, largeur, hauteur) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, largeur, hauteur);
}

/** Dessine le ticket deux fois : une première passe mesure sa hauteur réelle, la seconde dessine à la bonne taille. */
function dessinerSurCanevas(ticket, qr, options) {
  const brouillon = creerCanvasHorsEcran(LARGEUR_TOTALE_POINTS, HAUTEUR_MAX_ESTIMEE_POINTS);
  const ctxBrouillon = brouillon.getContext("2d");
  fondBlanc(ctxBrouillon, LARGEUR_TOTALE_POINTS, HAUTEUR_MAX_ESTIMEE_POINTS);
  const hauteur = dessinerTicket(ctxBrouillon, ticket, qr, options);

  const canvas = creerCanvasHorsEcran(LARGEUR_TOTALE_POINTS, hauteur);
  const ctx = canvas.getContext("2d");
  fondBlanc(ctx, LARGEUR_TOTALE_POINTS, hauteur);
  dessinerTicket(ctx, ticket, qr, options);
  return ctx.getImageData(0, 0, LARGEUR_TOTALE_POINTS, hauteur);
}

/** Convertit une image RGBA en bytes ESC/POS raster (GS v 0), 1 bit par pixel, MSB en premier. */
export function imageEnOctetsEscPosRaster(imageData, largeur, hauteur) {
  const largeurOctets = Math.ceil(largeur / 8);
  const donneesRaster = new Uint8Array(largeurOctets * hauteur);

  for (let y = 0; y < hauteur; y += 1) {
    for (let x = 0; x < largeur; x += 1) {
      const indexPixel = (y * largeur + x) * 4;
      const [r, g, b, a] = [
        imageData[indexPixel], imageData[indexPixel + 1], imageData[indexPixel + 2], imageData[indexPixel + 3],
      ];
      // Un pixel transparent compte comme blanc (fond de page), jamais comme noir.
      const luminance = a === 0 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b;
      if (luminance < SEUIL_NOIR) {
        const octetIndex = y * largeurOctets + (x >> 3);
        donneesRaster[octetIndex] |= 0x80 >> (x % 8);
      }
    }
  }

  const xL = largeurOctets & 0xff;
  const xH = (largeurOctets >> 8) & 0xff;
  const yL = hauteur & 0xff;
  const yH = (hauteur >> 8) & 0xff;
  const entete = Uint8Array.from([0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
  const piedDeCoupe = Uint8Array.from([0x1b, 0x64, 0x03]); // avance de 3 lignes avant arrachage

  const octets = new Uint8Array(entete.length + donneesRaster.length + piedDeCoupe.length);
  octets.set(entete, 0);
  octets.set(donneesRaster, entete.length);
  octets.set(piedDeCoupe, entete.length + donneesRaster.length);
  return octets;
}

/**
 * @param {ReturnType<import("../ticket/construireTicket.js").construireTicket>} ticket
 * @param {{ logoImage?: CanvasImageSource }} [options]
 * @returns {Uint8Array} Les octets ESC/POS prêts à envoyer en Bluetooth.
 */
export function construireOctetsRaster(ticket, options = {}) {
  const qr = construireMatriceQr(ticket.qrPayload);
  const { data, width, height } = dessinerSurCanevas(ticket, qr, options);
  return imageEnOctetsEscPosRaster(data, width, height);
}
