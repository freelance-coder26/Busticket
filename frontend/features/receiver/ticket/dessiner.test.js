import assert from "node:assert/strict";
import test from "node:test";
import { construireTicket, LARGEUR_TOTALE_POINTS, MARGE_POINTS } from "./construireTicket.js";
import { dessinerTicket } from "./dessiner.js";
import { construireMatriceQr } from "./qr.js";

const donnees = {
  transporteurNom: "Transporteur Démo Conakry",
  busCode: "BUS-1",
  numeroTicket: "BUS-1-20261130-0001",
  jour: "20261130",
  compteur: "0001",
  ligneNom: "36",
  terminus: "Kaloum",
  troncons: 3,
  tarifUnitaireGnf: 2000,
  montantGnf: 6000,
  dateAffichage: "30/11/2026",
  heureAffichage: "14:05",
  receveurCode: "D1",
};

/**
 * Faux contexte 2D minimal : il n'affiche rien, mais enregistre chaque appel pour qu'on puisse
 * vérifier que RIEN n'est jamais dessiné dans les marges blanches de 20 points. On ne peut pas
 * tester le rendu de police réel (polices/antialiasing) sans un vrai moteur de canvas, donc ce
 * test vérifie l'invariant garanti par construction : chaque dessin part de x = MARGE_POINTS (ou
 * y est ancré à x = LARGEUR_TOTALE_POINTS - MARGE_POINTS avec un alignement à droite), jamais
 * au-delà. La fidélité visuelle réelle reste à vérifier à l'écran et sur l'imprimante physique.
 */
function creerFauxContexte() {
  const appels = { fillRect: [], fillText: [] };
  return {
    appels,
    set font(_v) {},
    set textAlign(_v) { this._textAlign = _v; },
    get textAlign() { return this._textAlign; },
    set textBaseline(_v) {},
    set fillStyle(_v) {},
    fillRect(x, y, w, h) { appels.fillRect.push({ x, y, w, h }); },
    fillText(text, x, y) { appels.fillText.push({ text, x, y, alignement: this._textAlign }); },
    drawImage() {},
  };
}

test("tout ce qui est dessiné reste dans la zone utile : les marges de 20 points restent blanches", () => {
  const ticket = construireTicket(donnees);
  const qr = construireMatriceQr(ticket.qrPayload);
  const ctx = creerFauxContexte();
  dessinerTicket(ctx, ticket, qr);

  for (const rect of ctx.appels.fillRect) {
    assert.ok(rect.x >= MARGE_POINTS, `fillRect x=${rect.x} entre dans la marge gauche`);
    assert.ok(rect.x + rect.w <= LARGEUR_TOTALE_POINTS - MARGE_POINTS, `fillRect dépasse la marge droite (x+w=${rect.x + rect.w})`);
  }
  for (const texte of ctx.appels.fillText) {
    if (texte.alignement === "right") {
      assert.equal(texte.x, LARGEUR_TOTALE_POINTS - MARGE_POINTS);
    } else if (texte.alignement === "center") {
      assert.equal(texte.x, LARGEUR_TOTALE_POINTS / 2);
    } else {
      assert.equal(texte.x, MARGE_POINTS);
    }
  }
});

test("dessinerTicket renvoie une hauteur positive incluant la marge basse (zone d'arrachage)", () => {
  const ticket = construireTicket(donnees);
  const qr = construireMatriceQr(ticket.qrPayload);
  const hauteur = dessinerTicket(creerFauxContexte(), ticket, qr);
  assert.ok(hauteur > 200);
});

test("le QR est dessiné entièrement dans la zone utile (modules de 4 points)", () => {
  const ticket = construireTicket(donnees);
  const qr = construireMatriceQr(ticket.qrPayload);
  const ctx = creerFauxContexte();
  dessinerTicket(ctx, ticket, qr);
  const rectsQr = ctx.appels.fillRect.filter((rect) => rect.w === 4 && rect.h === 4);
  assert.ok(rectsQr.length > 0);
  for (const rect of rectsQr) {
    assert.ok(rect.x + rect.w <= LARGEUR_TOTALE_POINTS - MARGE_POINTS);
  }
});
