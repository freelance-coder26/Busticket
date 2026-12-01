"use client";

// Rendu écran du ticket. Utilise EXACTEMENT la même fonction de dessin (dessiner.js) que
// l'impression raster (printer/raster-ticket.js) : aperçu et papier sont donc garantis identiques,
// puisqu'aucun des deux ne recalcule sa propre mise en page.
import { useEffect, useRef } from "react";
import { construireTicket, LARGEUR_TOTALE_POINTS } from "./construireTicket.js";
import { dessinerTicket } from "./dessiner.js";
import { construireMatriceQr } from "./qr.js";

const HAUTEUR_BROUILLON_POINTS = 1200; // généreux : mesure la hauteur réelle avant le dessin final.

type DonneesTicket = Parameters<typeof construireTicket>[0];

export default function TicketPreview({ donnees }: { donnees: DonneesTicket }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ticket = construireTicket(donnees);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const qr = construireMatriceQr(ticket.qrPayload);

    canvas.width = LARGEUR_TOTALE_POINTS;
    canvas.height = HAUTEUR_BROUILLON_POINTS;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const hauteurReelle = dessinerTicket(ctx, ticket, qr);

    canvas.height = hauteurReelle;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, hauteurReelle);
    dessinerTicket(ctx, ticket, qr);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ticket est recalculé à l'identique à partir de `donnees`.
  }, [JSON.stringify(donnees)]);

  return (
    <canvas
      ref={canvasRef}
      className="receiver-ticket-canvas"
      role="img"
      aria-label={`Aperçu du ticket ${ticket.numeroTicket}`}
    />
  );
}
