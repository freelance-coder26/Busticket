// Les gestionnaires ne peuvent gérer que des comptes receveur, conformément à l'hypothèse validable du cahier.
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { receveurIdsEnServiceAujourdHui } from "../services/activite-jour.js";
import { writeAudit } from "../services/audit.js";
import { generateLogin } from "../utils/generate-login.js";
import { generatePassword } from "../utils/generate-password.js";
import { HttpError } from "../utils/http-error.js";
import { bornesJourConakry, dateJourConakry } from "../utils/jour-conakry.js";
import { parsePagination } from "../utils/pagination.js";
import { idSchema, nomSchema, parseBody } from "../utils/validation.js";
import { tenantId } from "./shared.js";

const router = Router();

// Un bus n'est exploité que par un seul receveur actif à la fois (même règle que l'attribution
// appareil ↔ receveur dans appareils.js), pour qu'un seul trajet puisse jamais s'ouvrir sur ce bus.
// `db` doit être le client de la transaction qui écrira ensuite, pour que la vérification et
// l'écriture voient un état cohérent (voir services/chauffeurs.js pour le même motif) ; la garantie
// réelle sous concurrence vient de l'index unique partiel posé en migration, ce contrôle n'étant là
// que pour un message d'erreur métier propre dans le cas séquentiel, pas pour la course elle-même.
async function assertBusAvailable(db, tenant, busId, excludeUserId) {
  const conflict = await db.utilisateur.findFirst({
    where: {
      transporteurId: tenant,
      busId,
      role: "RECEVEUR",
      actif: true,
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { nom: true },
  });
  if (conflict) {
    throw new HttpError(409, `Ce bus est déjà attribué au receveur « ${conflict.nom} ».`, "BUS_DEJA_ATTRIBUE");
  }
}

router.get("/utilisateurs", authenticate, authorize("utilisateurs"), async (request, response) => {
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 100 });
  const where = {
    transporteurId: tenantId(request),
    ...(request.user.role === "GESTIONNAIRE" ? { role: "RECEVEUR" } : {}),
  };
  const [total, utilisateurs] = await prisma.$transaction([
    prisma.utilisateur.count({ where }),
    prisma.utilisateur.findMany({
      where,
      select: {
        id: true, login: true, telephone: true, nom: true, role: true, actif: true, createdAt: true,
        busId: true, busAttribue: { select: { id: true, code: true, nom: true } },
      },
      orderBy: { nom: "asc" },
      skip,
      take,
    }),
  ]);
  // « Aujourd'hui » (En service / Hors service, page Équipe) n'est jamais stocké : même définition et
  // même requête que le KPI « Receveurs en service » du tableau de bord (voir routes/dashboard.js), pour
  // que les deux écrans affichent toujours le même chiffre. Calculé seulement si la page contient des
  // receveurs, pour ne pas alourdir la liste "Comptes" d'un gestionnaire qui n'en affiche aucun ce jour-là.
  const { start: debutJour, end: finJour } = bornesJourConakry(dateJourConakry(new Date()));
  const receveursEnService = utilisateurs.some((utilisateur) => utilisateur.role === "RECEVEUR")
    ? await receveurIdsEnServiceAujourdHui(prisma, where.transporteurId, { debutJour, finJour })
    : new Set();
  response.json({
    page,
    limite: pageSize,
    total,
    utilisateurs: utilisateurs.map((utilisateur) => ({
      ...utilisateur,
      ...(utilisateur.role === "RECEVEUR" ? { enServiceAujourdHui: receveursEnService.has(utilisateur.id) } : {}),
    })),
  });
});
router.post("/utilisateurs", authenticate, authorize("utilisateurs"), async (request, response) => {
  const input = parseBody(z.object({
    telephone: z.string().trim().max(40).optional(),
    nom: nomSchema,
    role: z.enum(["GESTIONNAIRE", "RECEVEUR", "CONTROLEUR"]),
    busId: idSchema.nullable().optional(),
  }).strict(), request.body);
  if (request.user.role === "GESTIONNAIRE" && input.role !== "RECEVEUR") {
    throw new HttpError(403, "Un gestionnaire ne peut créer que des comptes receveur.", "DROITS_INSUFFISANTS");
  }
  if (input.busId && input.role !== "RECEVEUR") {
    throw new HttpError(400, "Seul un compte receveur peut recevoir un bus attribué.", "BUS_ATTRIBUTION_INVALIDE");
  }
  const { busId, ...userData } = input;
  const tenant = tenantId(request);
  // Générés par le serveur, jamais saisis par le transporteur/gestionnaire : voir
  // utils/generate-password.js et utils/generate-login.js.
  const motDePasseGenere = generatePassword();
  const created = await prisma.$transaction(async (transaction) => {
    if (busId) {
      if (!(await transaction.bus.findFirst({ where: { id: busId, transporteurId: tenant, actif: true } }))) {
        throw new HttpError(400, "Le bus attribué est introuvable ou inactif.", "BUS_INVALIDE");
      }
      await assertBusAvailable(transaction, tenant, busId);
    }
    const login = await generateLogin(transaction, input.role);
    const user = await transaction.utilisateur.create({
      data: {
        ...userData,
        login,
        busId: busId ?? null,
        transporteurId: tenant,
        motDePasseHash: await bcrypt.hash(motDePasseGenere, 12),
        // Mot de passe choisi par le transporteur/gestionnaire, pas par le titulaire du compte :
        // changement imposé à la première connexion (voir POST /auth/changer-mot-de-passe).
        doitChangerMotDePasse: true,
      },
      select: { id: true, login: true, telephone: true, nom: true, role: true, actif: true, createdAt: true, busId: true },
    });
    await writeAudit(transaction, {
      transporteurId: tenant,
      acteurId: request.user.id,
      action: "UTILISATEUR_CREE",
      entite: "Utilisateur",
      entiteId: user.id,
      apres: { login: user.login, nom: user.nom, role: user.role },
    });
    return user;
  });
  response.status(201).json({ utilisateur: { ...created, motDePasseGenere } });
});
router.patch("/utilisateurs/:id", authenticate, authorize("utilisateurs"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const input = parseBody(z.object({
    nom: nomSchema.optional(),
    telephone: z.string().trim().max(40).nullable().optional(),
    actif: z.boolean().optional(),
    // Déclenche une réinitialisation : le serveur génère le nouveau mot de passe, jamais le
    // transporteur/gestionnaire qui l'exécute (voir utils/generate-password.js).
    reinitialiserMotDePasse: z.literal(true).optional(),
    busId: idSchema.nullable().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0), request.body);
  const tenant = tenantId(request);
  const motDePasseGenere = input.reinitialiserMotDePasse ? generatePassword() : null;
  const user = await prisma.$transaction(async (transaction) => {
    const before = await transaction.utilisateur.findFirst({
      where: { id, transporteurId: tenant },
      select: { id: true, login: true, telephone: true, nom: true, role: true, actif: true, busId: true },
    });
    if (!before) throw new HttpError(404, "Utilisateur introuvable.", "UTILISATEUR_INTROUVABLE");
    const { reinitialiserMotDePasse, busId, ...fields } = input;
    if (request.user.role === "GESTIONNAIRE" && before.role !== "RECEVEUR") {
      throw new HttpError(403, "Un gestionnaire ne peut modifier que les comptes receveur.", "DROITS_INSUFFISANTS");
    }
    if (busId !== undefined && busId !== null && before.role !== "RECEVEUR") {
      throw new HttpError(400, "Seul un compte receveur peut recevoir un bus attribué.", "BUS_ATTRIBUTION_INVALIDE");
    }
    if (busId) {
      if (!(await transaction.bus.findFirst({ where: { id: busId, transporteurId: tenant, actif: true } }))) {
        throw new HttpError(400, "Le bus attribué est introuvable ou inactif.", "BUS_INVALIDE");
      }
      await assertBusAvailable(transaction, tenant, busId, id);
    }
    const updated = await transaction.utilisateur.update({
      where: { id },
      data: {
        ...fields,
        ...(busId !== undefined ? { busId } : {}),
        // Un mot de passe réinitialisé par un tiers redevient temporaire, même si le compte avait
        // déjà effectué son changement obligatoire : voir POST /auth/changer-mot-de-passe.
        ...(motDePasseGenere ? { motDePasseHash: await bcrypt.hash(motDePasseGenere, 12), doitChangerMotDePasse: true } : {}),
      },
      select: { id: true, login: true, telephone: true, nom: true, role: true, actif: true, busId: true },
    });
    if (motDePasseGenere) {
      // Réinitialisation par un tiers : toutes les sessions ouvertes avec l'ancien mot de passe sont
      // coupées (section 3 du cahier des charges), le compteur d'échecs/verrouillage est aussi levé.
      await transaction.jetonRefresh.updateMany({
        where: { utilisateurId: id, revoqueAt: null },
        data: { revoqueAt: new Date() },
      });
      await transaction.utilisateur.update({
        where: { id },
        data: { tentativesEchouees: 0, verrouJusqua: null },
      });
    }
    await writeAudit(transaction, {
      transporteurId: tenant,
      acteurId: request.user.id,
      action: "UTILISATEUR_MODIFIE",
      entite: "Utilisateur",
      entiteId: id,
      avant: before,
      apres: { ...updated, motDePasseModifie: Boolean(reinitialiserMotDePasse) },
    });
    return updated;
  });
  response.json({ utilisateur: motDePasseGenere ? { ...user, motDePasseGenere } : user });
});

export default router;
