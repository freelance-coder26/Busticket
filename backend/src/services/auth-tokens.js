// Les jetons de renouvellement sont opaques et seule leur empreinte est conservée en base.
import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { ACCESS_TOKEN_TTL, JWT_ACCESS_SECRET, REFRESH_TOKEN_TTL_DAYS } from "../config/business.js";

export function hashRefreshToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createTokenPair(transaction, user, { remember = true } = {}) {
  const accessToken = jwt.sign(
    { role: user.role, transporteurId: user.transporteurId },
    JWT_ACCESS_SECRET,
    { subject: user.id, expiresIn: ACCESS_TOKEN_TTL },
  );
  const refreshToken = randomBytes(48).toString("base64url");
  const expireAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await transaction.jetonRefresh.create({
    data: {
      transporteurId: user.transporteurId,
      utilisateurId: user.id,
      empreinte: hashRefreshToken(refreshToken),
      expireAt,
      remember,
    },
  });
  return { accessToken, refreshToken, expireAt, remember };
}
