// L'espace plateforme ne peut consulter et gérer que les organisations et leurs comptes principaux.
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { invalidateTransporteurActifCache } from "../config/transporteur-actif-cache.js";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { writeAudit } from "../services/audit.js";
import { parseDateRange } from "../utils/date-range.js";
import { generateLogin } from "../utils/generate-login.js";
import { generatePassword } from "../utils/generate-password.js";
import { HttpError } from "../utils/http-error.js";
import { parsePagination } from "../utils/pagination.js";
import { idSchema, nomSchema, parseBody } from "../utils/validation.js";

const router = Router();

router.get("/transporteurs", authenticate, authorize("transporteurs"), async (request, response) => {
  const { page, pageSize, skip, take } = parsePagination(request.query, { defaultLimit: 100 });
  const [total, transporteurs] = await prisma.$transaction([
    prisma.transporteur.count(),
    prisma.transporteur.findMany({ orderBy: { nom: "asc" }, skip, take }),
  ]);
  response.json({ page, limite: pageSize, total, transporteurs });
});

// Vue consolidée multi-tenant réservée à l'espace plateforme : seule route de l'API qui agrège
// volontairement à travers tous les transporteurs (partout ailleurs, chaque route reste cloisonnée
// par tenant, voir routes/shared.js). « Silencieux » signale un transporteur actif sans aucune vente
// sur la période choisie ; « dernière vente » n'est, elle, jamais bornée à la période, pour rester un
// vrai signal d'activité même quand la période choisie est en dehors de toute activité récente.
router.get("/transporteurs/stats", authenticate, authorize("transporteurs"), async (request, response) => {
  const range = parseDateRange(request.query, { defaultToToday: true });
  if (!range) throw new HttpError(400, "La période doit utiliser des dates AAAA-MM-JJ valides.", "PERIODE_INVALIDE");
  const { from, to, start, end } = range;
  const activeSalesWhere = { vendueAtClient: { gte: start, lt: end }, annulation: null };

  const [
    transporteurs, salesByTransporteur, lastSaleByTransporteur,
    activeBusByTransporteur, activeReceiverByTransporteur, openServicesByTransporteur,
  ] = await prisma.$transaction([
    prisma.transporteur.findMany({ orderBy: { nom: "asc" } }),
    prisma.vente.groupBy({ by: ["transporteurId"], where: activeSalesWhere, _sum: { montantGnf: true }, _count: true }),
    prisma.vente.groupBy({ by: ["transporteurId"], _max: { vendueAtClient: true } }),
    prisma.bus.groupBy({ by: ["transporteurId"], where: { actif: true }, _count: true }),
    prisma.utilisateur.groupBy({ by: ["transporteurId"], where: { role: "RECEVEUR", actif: true }, _count: true }),
    prisma.service.groupBy({ by: ["transporteurId"], where: { statut: "OUVERT" }, _count: true }),
  ]);

  const salesMap = new Map(salesByTransporteur.map((row) => [row.transporteurId, { tickets: row._count, recettesGnf: row._sum.montantGnf ?? 0 }]));
  const lastSaleMap = new Map(lastSaleByTransporteur.map((row) => [row.transporteurId, row._max.vendueAtClient]));
  const activeBusMap = new Map(activeBusByTransporteur.map((row) => [row.transporteurId, row._count]));
  const activeReceiverMap = new Map(activeReceiverByTransporteur.map((row) => [row.transporteurId, row._count]));
  const openServicesMap = new Map(openServicesByTransporteur.map((row) => [row.transporteurId, row._count]));

  const detail = transporteurs.map((transporteur) => {
    const ventes = salesMap.get(transporteur.id) ?? { tickets: 0, recettesGnf: 0 };
    return {
      id: transporteur.id,
      nom: transporteur.nom,
      actif: transporteur.actif,
      busActifs: activeBusMap.get(transporteur.id) ?? 0,
      receveursActifs: activeReceiverMap.get(transporteur.id) ?? 0,
      tickets: ventes.tickets,
      recettesGnf: ventes.recettesGnf,
      derniereVenteAt: lastSaleMap.get(transporteur.id)?.toISOString() ?? null,
      silencieux: transporteur.actif && ventes.tickets === 0,
    };
  });

  response.json({
    periode: { du: from, au: to },
    global: {
      transporteursActifs: transporteurs.filter((transporteur) => transporteur.actif).length,
      recettesTotalesGnf: detail.reduce((total, row) => total + row.recettesGnf, 0),
      ticketsVendus: detail.reduce((total, row) => total + row.tickets, 0),
      servicesOuverts: [...openServicesMap.values()].reduce((total, count) => total + count, 0),
    },
    transporteurs: detail,
  });
});
router.post("/transporteurs", authenticate, authorize("transporteurs"), async (request, response) => {
  const input = parseBody(z.object({
    nom: nomSchema,
    nomPrincipal: nomSchema,
  }).strict(), request.body);
  // Généré par le serveur, jamais saisi par la plateforme : voir utils/generate-password.js et
  // utils/generate-login.js.
  const motDePasseGenere = generatePassword();
  const passwordHash = await bcrypt.hash(motDePasseGenere, 12);
  const result = await prisma.$transaction(async (transaction) => {
    const transporteur = await transaction.transporteur.create({ data: { nom: input.nom } });
    const login = await generateLogin(transaction, "TRANSPORTEUR");
    const primaryUser = await transaction.utilisateur.create({
      data: {
        transporteurId: transporteur.id,
        login,
        nom: input.nomPrincipal,
        motDePasseHash: passwordHash,
        role: "TRANSPORTEUR",
        // Mot de passe choisi par la plateforme, pas par le transporteur : changement imposé à la
        // première connexion (voir POST /auth/changer-mot-de-passe).
        doitChangerMotDePasse: true,
      },
    });
    await writeAudit(transaction, {
      transporteurId: transporteur.id,
      acteurId: request.user.id,
      action: "TRANSPORTEUR_CREE",
      entite: "Transporteur",
      entiteId: transporteur.id,
      apres: { nom: transporteur.nom, comptePrincipalId: primaryUser.id },
    });
    return { transporteur, comptePrincipal: { id: primaryUser.id, login: primaryUser.login, role: primaryUser.role } };
  });
  response.status(201).json({ ...result, comptePrincipal: { ...result.comptePrincipal, motDePasseGenere } });
});
router.patch("/transporteurs/:id", authenticate, authorize("transporteurs"), async (request, response) => {
  const id = parseBody(idSchema, request.params.id);
  const input = parseBody(z.object({
    nom: nomSchema.optional(),
    actif: z.boolean().optional(),
    // Réinitialise le mot de passe du compte principal (role TRANSPORTEUR) de cette organisation. Le
    // serveur génère toujours le nouveau mot de passe, jamais la plateforme qui déclenche l'action (voir
    // utils/generate-password.js), et impose son changement à la prochaine connexion : la plateforme ne
    // doit pas en garder une connaissance durable (même raisonnement qu'à la création, voir POST ci-dessus).
    reinitialiserMotDePasse: z.literal(true).optional(),
  }).strict().refine(
    (value) => Object.keys(value).length > 0,
    "Au moins un champ doit être modifié.",
  ), request.body);
  const { reinitialiserMotDePasse, ...fields } = input;

  if (reinitialiserMotDePasse) {
    const motDePasseGenere = generatePassword();
    const comptePrincipal = await prisma.$transaction(async (transaction) => {
      const compte = await transaction.utilisateur.findFirst({ where: { transporteurId: id, role: "TRANSPORTEUR" } });
      if (!compte) throw new HttpError(404, "Compte principal introuvable pour ce transporteur.", "COMPTE_PRINCIPAL_INTROUVABLE");
      const updated = await transaction.utilisateur.update({
        where: { id: compte.id },
        data: {
          motDePasseHash: await bcrypt.hash(motDePasseGenere, 12),
          doitChangerMotDePasse: true,
          tentativesEchouees: 0,
          verrouJusqua: null,
        },
        select: { id: true, login: true },
      });
      // Réinitialisation par la plateforme : toutes les sessions ouvertes avec l'ancien mot de passe
      // sont coupées (section 3 du cahier des charges).
      await transaction.jetonRefresh.updateMany({
        where: { utilisateurId: compte.id, revoqueAt: null },
        data: { revoqueAt: new Date() },
      });
      await writeAudit(transaction, {
        transporteurId: id,
        acteurId: request.user.id,
        action: "UTILISATEUR_MODIFIE",
        entite: "Utilisateur",
        entiteId: updated.id,
        apres: { motDePasseModifie: true },
      });
      return updated;
    });
    response.json({ comptePrincipal: { ...comptePrincipal, motDePasseGenere } });
    return;
  }

  const result = await prisma.$transaction(async (transaction) => {
    const before = await transaction.transporteur.findUnique({ where: { id } });
    if (!before) throw new HttpError(404, "Transporteur introuvable.", "TRANSPORTEUR_INTROUVABLE");
    const after = await transaction.transporteur.update({ where: { id }, data: fields });
    await writeAudit(transaction, {
      transporteurId: id,
      acteurId: request.user.id,
      action: "TRANSPORTEUR_MODIFIE",
      entite: "Transporteur",
      entiteId: id,
      avant: { nom: before.nom, actif: before.actif },
      apres: { nom: after.nom, actif: after.actif },
    });
    return after;
  });
  // Un transporteur (dés)activé doit couper ou rendre l'accès à ses comptes immédiatement : le cache
  // lu par authenticate() (voir config/transporteur-actif-cache.js) ne doit pas retenir l'ancien état.
  invalidateTransporteurActifCache(id);
  response.json({ transporteur: result });
});

export default router;
