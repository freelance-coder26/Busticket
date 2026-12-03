// Les routes d'authentification délivrent des accès courts et renouvellent les jetons opaques à usage unique.
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { authenticateMotDePasseEnAttenteAutorise } from "../middleware/authenticate.js";
import { HttpError } from "../utils/http-error.js";
import { parseBody } from "../utils/validation.js";
import { createTokenPair, hashRefreshToken } from "../services/auth-tokens.js";
import { clearRefreshCookie, readRefreshCookie, writeRefreshCookie } from "../utils/cookies.js";
import { REFRESH_TOKEN_TTL_DAYS } from "../config/business.js";
import { verifyOrigin } from "../middleware/verify-origin.js";
import { writeAudit } from "../services/audit.js";

const router = Router();
const loginSchema = z.object({
  login: z.string().trim().min(1).max(120),
  motDePasse: z.string().min(1).max(200),
  // Facultatif : l'espace de connexion attendu par la page qui appelle (voir app/page.tsx et
  // app/plateforme/page.tsx côté frontend). Permet de refuser un rôle qui ne correspond pas à l'espace
  // AVANT d'émettre des jetons, plutôt que de les délivrer puis de les ignorer côté client — avec le
  // même message générique qu'un échec d'identifiants (voir plus bas).
  espace: z.enum(["plateforme", "standard"]).optional(),
}).strict();
const REFRESH_TTL_MS = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
// Hash bcrypt (coût 12) factice : comparé même quand le login n'existe pas, pour que le temps de réponse
// ne révèle pas si c'est le compte ou le mot de passe qui est incorrect.
const DUMMY_PASSWORD_HASH = "$2a$12$CwTycUXWue0Thq9StjUM0uJ8w0M4m0R/9BY9pJyaMz7z6v/OqBq9S";

function publicUser(user) {
  return {
    id: user.id,
    nom: user.nom,
    login: user.login,
    role: user.role,
    transporteurId: user.transporteurId,
    doitChangerMotDePasse: user.doitChangerMotDePasse,
  };
}

// La connexion ne révèle pas si l'identifiant, le mot de passe ou le tenant est incorrect.
router.post("/login", async (request, response) => {
  const input = parseBody(loginSchema, request.body);
  const user = await prisma.utilisateur.findFirst({
    where: { login: input.login },
  });
  const passwordOk = await bcrypt.compare(input.motDePasse, user?.motDePasseHash ?? DUMMY_PASSWORD_HASH);
  if (!user || !user.actif || !passwordOk) {
    throw new HttpError(401, "Identifiants incorrects.", "IDENTIFIANTS_INVALIDES");
  }
  if (user.transporteurId && !(await prisma.transporteur.findFirst({
    where: { id: user.transporteurId, actif: true },
    select: { id: true },
  }))) {
    throw new HttpError(401, "Identifiants incorrects.", "IDENTIFIANTS_INVALIDES");
  }
  // Message volontairement identique à l'échec d'identifiants : préciser la nature du refus révélerait
  // qu'un login/mot de passe donné est valide pour le rôle plateforme (ou l'inverse), ce qui transformerait
  // ce point de connexion en oracle de validation de mot de passe pour les comptes à fort privilège.
  if (
    (input.espace === "plateforme" && user.role !== "ADMIN_PLATEFORME") ||
    (input.espace === "standard" && user.role === "ADMIN_PLATEFORME")
  ) {
    throw new HttpError(401, "Identifiants incorrects.", "IDENTIFIANTS_INVALIDES");
  }

  const tokens = await prisma.$transaction(async (transaction) => {
    const pair = await createTokenPair(transaction, user);
    // Seule la connexion d'un receveur alimente l'activité récente du tableau de bord transporteur
    // (voir routes/dashboard.js) : celle d'un transporteur/gestionnaire/contrôleur n'intéresse personne d'autre.
    if (user.transporteurId && user.role === "RECEVEUR") {
      await writeAudit(transaction, {
        transporteurId: user.transporteurId,
        acteurId: user.id,
        action: "CONNEXION",
        entite: "Utilisateur",
        entiteId: user.id,
      });
    }
    return pair;
  });
  writeRefreshCookie(response, tokens.refreshToken, REFRESH_TTL_MS);
  response.json({ utilisateur: publicUser(user), accessToken: tokens.accessToken });
});

// Le jeton de renouvellement voyage en cookie HttpOnly ; la rotation révoque l'ancien avant d'émettre un nouveau.
router.post("/refresh", verifyOrigin, async (request, response) => {
  const refreshToken = readRefreshCookie(request);
  if (!refreshToken) throw new HttpError(401, "Jeton de renouvellement invalide ou expiré.", "REFRESH_INVALIDE");
  const fingerprint = hashRefreshToken(refreshToken);
  const result = await prisma.$transaction(async (transaction) => {
    const stored = await transaction.jetonRefresh.findUnique({
      where: { empreinte: fingerprint },
      include: { utilisateur: true },
    });

    // Un jeton déjà révoqué qui réapparaît est un rejeu (vol potentiel), pas une simple expiration : par
    // précaution, toute la famille de jetons actifs de l'utilisateur est révoquée plutôt que ce seul jeton.
    // La révocation passe par le client Prisma de premier niveau (pas `transaction`) pour qu'elle reste
    // acquise même si la transaction en cours est annulée juste après par le throw qui suit.
    if (stored?.revoqueAt) {
      await prisma.jetonRefresh.updateMany({
        where: { utilisateurId: stored.utilisateurId, revoqueAt: null },
        data: { revoqueAt: new Date() },
      });
      throw new HttpError(401, "Jeton de renouvellement déjà utilisé.", "REFRESH_INVALIDE");
    }

    if (
      !stored ||
      stored.expireAt <= new Date() ||
      !stored.utilisateur.actif ||
      (stored.transporteurId && !(await transaction.transporteur.findFirst({
        where: { id: stored.transporteurId, actif: true },
        select: { id: true },
      })))
    ) {
      throw new HttpError(401, "Jeton de renouvellement invalide ou expiré.", "REFRESH_INVALIDE");
    }

    const revoked = await transaction.jetonRefresh.updateMany({
      where: { id: stored.id, revoqueAt: null, expireAt: { gt: new Date() } },
      data: { revoqueAt: new Date() },
    });
    if (revoked.count !== 1) {
      throw new HttpError(401, "Jeton de renouvellement déjà utilisé.", "REFRESH_INVALIDE");
    }
    const tokens = await createTokenPair(transaction, stored.utilisateur);
    return { utilisateur: publicUser(stored.utilisateur), tokens };
  });
  writeRefreshCookie(response, result.tokens.refreshToken, REFRESH_TTL_MS);
  response.json({ utilisateur: result.utilisateur, accessToken: result.tokens.accessToken });
});

// La déconnexion invalide uniquement le jeton de renouvellement présenté par le cookie et le vide.
router.post("/logout", verifyOrigin, authenticateMotDePasseEnAttenteAutorise, async (request, response) => {
  const refreshToken = readRefreshCookie(request);
  if (refreshToken) {
    await prisma.jetonRefresh.updateMany({
      where: {
        empreinte: hashRefreshToken(refreshToken),
        utilisateurId: request.user.id,
        revoqueAt: null,
      },
      data: { revoqueAt: new Date() },
    });
  }
  clearRefreshCookie(response);
  response.status(204).end();
});

// Le client récupère le rôle et le tenant depuis la base plutôt que depuis des champs libres.
router.get("/me", authenticateMotDePasseEnAttenteAutorise, (request, response) => {
  response.json({ utilisateur: request.user });
});

const changePasswordSchema = z.object({
  motDePasseActuel: z.string().min(1).max(200),
  nouveauMotDePasse: z.string().min(8).max(200),
}).strict().refine(
  (value) => value.nouveauMotDePasse !== value.motDePasseActuel,
  "Le nouveau mot de passe doit être différent de l'actuel.",
);

// Seule route qui permette à un compte de sortir par lui-même de doitChangerMotDePasse : la
// réinitialisation par un tiers (plateforme, transporteur, gestionnaire) remet toujours ce drapeau à
// vrai (voir routes/transporteurs.js et routes/utilisateurs.js), donc seul l'utilisateur concerné,
// via son propre mot de passe actuel, peut le repasser à faux.
router.post("/changer-mot-de-passe", authenticateMotDePasseEnAttenteAutorise, async (request, response) => {
  const input = parseBody(changePasswordSchema, request.body);
  const user = await prisma.utilisateur.findUniqueOrThrow({ where: { id: request.user.id } });
  const motDePasseOk = await bcrypt.compare(input.motDePasseActuel, user.motDePasseHash);
  if (!motDePasseOk) {
    throw new HttpError(401, "Mot de passe actuel incorrect.", "MOT_DE_PASSE_ACTUEL_INVALIDE");
  }
  const motDePasseHash = await bcrypt.hash(input.nouveauMotDePasse, 12);
  const updated = await prisma.$transaction(async (transaction) => {
    const after = await transaction.utilisateur.update({
      where: { id: user.id },
      data: { motDePasseHash, doitChangerMotDePasse: false },
    });
    if (after.transporteurId) {
      await writeAudit(transaction, {
        transporteurId: after.transporteurId,
        acteurId: after.id,
        action: "MOT_DE_PASSE_CHANGE",
        entite: "Utilisateur",
        entiteId: after.id,
      });
    }
    return after;
  });
  response.json({ utilisateur: publicUser(updated) });
});

export default router;
