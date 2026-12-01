import assert from "node:assert/strict";
import test from "node:test";
import { construireTicket } from "../ticket/construireTicket.js";
import {
  buildTestPrintBytes,
  buildTicketBytes,
  encodePc858,
  formatTicketLines,
} from "./escpos.js";

const donneesTicket = {
  transporteurNom: "Transporteur Démo Conakry",
  busCode: "BUS-1",
  numeroTicket: "BUS-1-20261113-0001",
  jour: "20261113",
  compteur: "0001",
  ligneNom: "36",
  terminus: "Kaloum",
  troncons: 6,
  tarifUnitaireGnf: 2000,
  montantGnf: 12000,
  dateAffichage: "13/11/2026",
  heureAffichage: "10:00",
  receveurCode: "receveur1",
};
const ticket = construireTicket(donneesTicket);

function containsBytes(haystack, needle) {
  return haystack.some((_, start) => needle.every((byte, offset) => haystack[start + offset] === byte));
}

test("génère les octets ESC/POS d'un ticket normal sans mention de duplicata", () => {
  const bytes = buildTicketBytes(ticket, { widthMm: 58 });
  const output = Array.from(bytes);

  assert.deepEqual(output.slice(0, 5), [0x1b, 0x40, 0x1b, 0x74, 19]);
  assert.equal(containsBytes(output, encodePc858("DUPLICATA")), false);
  assert.equal(containsBytes(output, encodePc858("BUS-1-20261113-0001")), true);
});

test("marque explicitement les réimpressions comme DUPLICATA", () => {
  const normal = buildTicketBytes(ticket);
  const duplicate = buildTicketBytes(ticket, { duplicate: true });

  assert.notDeepEqual(duplicate, normal);
  assert.equal(containsBytes(Array.from(duplicate), encodePc858("DUPLICATA")), true);
  assert.equal(formatTicketLines(ticket, { duplicate: true })[1].includes("DUPLICATA"), true);
});

test("encode les accents français en PC858", () => {
  assert.deepEqual(
    Array.from(encodePc858("éèêëàâäçîïôöùûüÉÈÇ")),
    [0x82, 0x8a, 0x88, 0x89, 0x85, 0x83, 0x84, 0x87, 0x8c, 0x8b, 0x93, 0x94, 0x97, 0x96, 0x81, 0x90, 0xd4, 0x80],
  );
  assert.equal(encodePc858("é")[0], 0x82);
});

test("adapte le retour à la ligne aux largeurs 58 mm et 80 mm", () => {
  const ticketNomLong = construireTicket({
    ...donneesTicket,
    transporteurNom: "Transporteur avec un nom exceptionnellement long à Conakry",
  });
  for (const [widthMm, columns] of [[58, 32], [80, 48]]) {
    const lines = formatTicketLines(ticketNomLong, { widthMm });
    assert.ok(lines.every((line) => encodePc858(line).length <= columns));
    assert.ok(buildTicketBytes(ticket, { widthMm }) instanceof Uint8Array);
  }
});

test("génère une page de test avec les accents sans vente", () => {
  const bytes = buildTestPrintBytes(80);
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes.includes(0x82), true);
  assert.equal(containsBytes(Array.from(buildTicketBytes(ticket, { widthMm: 80 })), encodePc858("BUS-1-20261113-0001")), true);
});

test("le QR est transmis en texte brut, faute de pouvoir être dessiné en mode texte", () => {
  const lines = formatTicketLines(ticket, { widthMm: 80 });
  assert.ok(lines.some((line) => line.includes("QR")));
});
