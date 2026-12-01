/**
 * Dessine un ticket (produit par construireTicket.js) sur n'importe quel contexte 2D : l'aperçu
 * écran (TicketPreview.tsx, un <canvas> réel) et l'impression (printer/raster-ticket.js, un canvas
 * hors écran) appellent CETTE MÊME fonction, ce qui garantit qu'ils sont visuellement identiques.
 *
 * Toutes les positions horizontales sont calculées à partir de la grille de colonnes (jamais à
 * partir d'une largeur de texte mesurée), afin que les marges de 20 points restent blanches par
 * construction, quel que soit le moteur de rendu : on écrit toujours entre x = MARGE_POINTS et
 * x = LARGEUR_TOTALE_POINTS - MARGE_POINTS, jamais au-delà.
 */
import { COLONNES, COLONNE_POINTS, LARGEUR_TOTALE_POINTS, MARGE_POINTS } from "./construireTicket.js";
import { MODULE_POINTS } from "./qr.js";

export const MARGE_HAUT_POINTS = 16;
export const MARGE_BAS_POINTS = 34; // zone d'arrachage
const X_GAUCHE = MARGE_POINTS;
const X_DROITE = LARGEUR_TOTALE_POINTS - MARGE_POINTS;

const POLICE = "monospace";
const TAILLE_NORMALE = 20;
const TAILLE_DOUBLE = TAILLE_NORMALE * 2;
const HAUTEUR_LIGNE_NORMALE = Math.round(TAILLE_NORMALE * 1.3);
const HAUTEUR_LIGNE_DOUBLE = Math.round(TAILLE_DOUBLE * 1.3);
const EPAISSEUR_SEPARATEUR = 2;
const ESPACE_SEPARATEUR = 6;

function texte(ctx, contenu, x, y, { taille = TAILLE_NORMALE, gras = false, alignement = "left" } = {}) {
  ctx.font = `${gras ? "bold " : ""}${taille}px ${POLICE}`;
  ctx.textAlign = alignement;
  ctx.textBaseline = "top";
  ctx.fillStyle = "#000000";
  ctx.fillText(contenu, x, y);
}

function separateur(ctx, y) {
  ctx.fillStyle = "#000000";
  ctx.fillRect(X_GAUCHE, y, X_DROITE - X_GAUCHE, EPAISSEUR_SEPARATEUR);
  return y + EPAISSEUR_SEPARATEUR + ESPACE_SEPARATEUR;
}

function dessinerQr(ctx, qr, x, y) {
  ctx.fillStyle = "#000000";
  for (let row = 0; row < qr.taille; row += 1) {
    for (let col = 0; col < qr.taille; col += 1) {
      if (qr.modules[row][col]) {
        ctx.fillRect(x + col * MODULE_POINTS, y + row * MODULE_POINTS, MODULE_POINTS, MODULE_POINTS);
      }
    }
  }
  return qr.taille * MODULE_POINTS;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {ReturnType<import("./construireTicket.js").construireTicket>} ticket
 * @param {ReturnType<import("./qr.js").construireMatriceQr>} qr
 * @param {{ logoImage?: CanvasImageSource }} [options] Image du logo 1 bit (fichier non fourni à ce jour, voir livraison).
 * @returns {number} La hauteur totale dessinée, en points (= pixels à 203 dpi).
 */
export function dessinerTicket(ctx, ticket, qr, options = {}) {
  let y = MARGE_HAUT_POINTS;

  // En-tête : logo si fourni, sinon un repli texte tant que l'asset 1 bit n'a pas été livré.
  if (options.logoImage) {
    ctx.drawImage(options.logoImage, X_GAUCHE, y, X_DROITE - X_GAUCHE, COLONNE_POINTS * 3);
    y += COLONNE_POINTS * 3 + ESPACE_SEPARATEUR;
  } else {
    texte(ctx, "MAGBANA", LARGEUR_TOTALE_POINTS / 2, y, { gras: true, alignement: "center" });
    y += HAUTEUR_LIGNE_NORMALE;
  }
  y = separateur(ctx, y);

  for (const ligne of ticket.lignesEnTete) {
    texte(ctx, ligne, X_GAUCHE, y);
    y += HAUTEUR_LIGNE_NORMALE;
  }
  y = separateur(ctx, y);

  if (ticket.duplicata) {
    texte(ctx, ticket.ligneDuplicata, LARGEUR_TOTALE_POINTS / 2, y, { gras: true, alignement: "center" });
    y += HAUTEUR_LIGNE_NORMALE;
    y = separateur(ctx, y);
  }

  for (const ligne of ticket.lignesTicketNumero) {
    texte(ctx, ligne, X_GAUCHE, y, { gras: true });
    y += HAUTEUR_LIGNE_NORMALE;
  }
  texte(ctx, ticket.ligneDate, X_GAUCHE, y);
  texte(ctx, ticket.ligneHeure, X_DROITE, y, { alignement: "right" });
  y += HAUTEUR_LIGNE_NORMALE;
  y = separateur(ctx, y);

  texte(ctx, ticket.ligneTrajet, X_GAUCHE, y);
  y += HAUTEUR_LIGNE_NORMALE;
  texte(ctx, ticket.ligneTroncons, X_GAUCHE, y);
  y += HAUTEUR_LIGNE_NORMALE;
  y = separateur(ctx, y);

  texte(ctx, ticket.total.label, X_GAUCHE, y);
  texte(ctx, ticket.total.montant, X_DROITE, y, { taille: TAILLE_DOUBLE, gras: true, alignement: "right" });
  y += HAUTEUR_LIGNE_DOUBLE;
  y = separateur(ctx, y);

  const yPied = y;
  const hauteurQr = dessinerQr(ctx, qr, X_GAUCHE, yPied);
  let yDroite = yPied;
  for (const ligne of ticket.piedDroite) {
    texte(ctx, ligne, X_DROITE, yDroite, { alignement: "right" });
    yDroite += HAUTEUR_LIGNE_NORMALE;
  }
  y += Math.max(hauteurQr, ticket.piedDroite.length * HAUTEUR_LIGNE_NORMALE);

  return y + MARGE_BAS_POINTS;
}

export { COLONNES, COLONNE_POINTS, X_DROITE, X_GAUCHE };
