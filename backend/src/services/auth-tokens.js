// Les jetons de renouvellement sont opaques et seule leur empreinte est conservée en base.
import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { ACCESS_TOKEN_TTL, JWT_ACCESS_SECRET, JWT_ACCESS_SECRETS_VERIFY, REFRESH_TOKEN_TTL_DAYS } from "../config/business.js";

export function hashRefreshToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

// Toujours signé avec la clé COURANTE (JWT_ACCESS_SECRET), jamais l'ancienne : seule la vérification
// tolère les deux pendant une rotation (voir verifyAccessToken ci-dessous).
export async function createTokenPair(transaction, user, { remember = true, agentUtilisateur, adresseIp } = {}) {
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
      agentUtilisateur: agentUtilisateur?.slice(0, 255),
      adresseIp,
    },
  });
  return { accessToken, refreshToken, expireAt, remember };
}

// Essaie chaque clé de JWT_ACCESS_SECRETS_VERIFY (la courante, puis l'ancienne si une rotation est en
// cours) : un jeton émis avant la rotation reste accepté jusqu'à son expiration naturelle plutôt que de
// déconnecter tout le monde au redémarrage qui suit un changement de clé.
export function verifyAccessToken(token, { ignoreExpiration = false } = {}) {
  let lastError;
  for (const secret of JWT_ACCESS_SECRETS_VERIFY) {
    try {
      return jwt.verify(token, secret, { algorithms: ["HS256"], ignoreExpiration });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
