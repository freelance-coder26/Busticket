import assert from "node:assert/strict";
import test from "node:test";
import { imageEnOctetsEscPosRaster } from "./raster-ticket.js";

// On fabrique à la main une image RGBA minuscule (2x2) plutôt que de passer par un vrai canvas
// (indisponible en Node sans dépendance native) : ce test couvre uniquement l'empaquetage en bits
// ESC/POS, pas le rendu du ticket lui-même (voir ticket/dessiner.test.js pour les marges, et la
// livraison pour ce qui reste à vérifier visuellement sur un vrai appareil/imprimante).
function pixel([r, g, b, a]) { return [r, g, b, a]; }
const BLANC = pixel([255, 255, 255, 255]);
const NOIR = pixel([0, 0, 0, 255]);
const TRANSPARENT = pixel([0, 0, 0, 0]);

function image(pixels) { return Uint8ClampedArray.from(pixels.flat()); }

test("en-tête ESC/POS GS v 0 correcte (largeur en octets, hauteur, commande)", () => {
  const data = image([BLANC, BLANC, BLANC, BLANC]); // 2x2 tout blanc
  const octets = imageEnOctetsEscPosRaster(data, 2, 2);
  // ESC @, puis GS v 0 m xL xH yL yH
  assert.deepEqual(Array.from(octets.slice(0, 10)), [0x1b, 0x40, 0x1d, 0x76, 0x30, 0x00, 1, 0, 2, 0]);
});

test("un pixel noir met le bit correspondant à 1, MSB en premier", () => {
  // Image 8x1 : premier pixel noir, les 7 autres blancs → doit donner l'octet 0b10000000.
  const pixels = [NOIR, ...Array.from({ length: 7 }, () => BLANC)];
  const octets = imageEnOctetsEscPosRaster(image(pixels), 8, 1);
  const donneesRaster = octets.slice(10); // après l'en-tête
  assert.equal(donneesRaster[0], 0b10000000);
});

test("un pixel totalement transparent compte comme blanc, jamais comme noir", () => {
  const pixels = [TRANSPARENT, ...Array.from({ length: 7 }, () => BLANC)];
  const octets = imageEnOctetsEscPosRaster(image(pixels), 8, 1);
  assert.equal(octets.slice(10)[0], 0b00000000);
});

test("une largeur non multiple de 8 est complétée par du blanc (bits à 0), jamais tronquée", () => {
  const pixels = [NOIR, NOIR, NOIR]; // largeur 3 : doit tenir sur 1 octet, complété de 5 zéros
  const octets = imageEnOctetsEscPosRaster(image(pixels), 3, 1);
  assert.equal(octets[6], 1); // xL = ceil(3/8) = 1 octet de large
  assert.equal(octets.slice(10)[0], 0b11100000);
});
