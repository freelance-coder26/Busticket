// Rotation de JWT_ACCESS_SECRET (voir config/business.js, services/auth-tokens.js) : un jeton déjà émis
// sous l'ancienne clé doit rester accepté pendant la transition, sans qu'aucun nouveau jeton ne soit
// jamais signé avec cette ancienne clé. Module pur, sans base de données.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";

const currentSecret = randomBytes(48).toString("base64url");
const previousSecret = randomBytes(48).toString("base64url");
process.env.JWT_ACCESS_SECRET = currentSecret;
process.env.JWT_ACCESS_SECRET_PREVIOUS = previousSecret;

const { createTokenPair, verifyAccessToken } = await import("../src/services/auth-tokens.js");

test("verifyAccessToken accepte la clé courante et l'ancienne, refuse toute autre clé", () => {
  const claims = { sub: "11111111-1111-1111-1111-111111111111", role: "TRANSPORTEUR", transporteurId: null };
  const currentToken = jwt.sign(claims, currentSecret, { expiresIn: "15m" });
  const previousToken = jwt.sign(claims, previousSecret, { expiresIn: "15m" });
  const unknownToken = jwt.sign(claims, randomBytes(48).toString("base64url"), { expiresIn: "15m" });

  assert.equal(verifyAccessToken(currentToken).sub, claims.sub);
  assert.equal(verifyAccessToken(previousToken).sub, claims.sub);
  assert.throws(() => verifyAccessToken(unknownToken), /invalid signature/);
});

test("createTokenPair signe toujours avec la clé courante, jamais avec l'ancienne", async () => {
  const user = { id: "22222222-2222-2222-2222-222222222222", role: "TRANSPORTEUR", transporteurId: null };
  const fakeTransaction = { jetonRefresh: { create: async () => undefined } };
  const { accessToken } = await createTokenPair(fakeTransaction, user, {});

  assert.doesNotThrow(() => jwt.verify(accessToken, currentSecret));
  assert.throws(() => jwt.verify(accessToken, previousSecret), /invalid signature/);
});

test("un jeton expiré reste refusé même signé avec une clé valide (la rotation ne prolonge pas la durée de vie)", () => {
  const claims = { sub: "33333333-3333-3333-3333-333333333333" };
  const expiredToken = jwt.sign(claims, previousSecret, { expiresIn: -10 });
  assert.throws(() => verifyAccessToken(expiredToken), /jwt expired/);
});
