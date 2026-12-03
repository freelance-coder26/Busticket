// Tableau de bord transporteur : un seul endpoint renvoie tout ce qu'affiche l'écran (section 5 du
// cahier des charges Équipe/Dashboard), pour éviter les multiples allers-retours de l'ancien tableau de
// bord basé sur /rapports (toujours servi tel quel, voir routes/reports.js : rien n'y est modifié).
import { Router } from "express";
import { prisma } from "../db.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";
import { HttpError } from "../utils/http-error.js";
import { bornesJourConakry, dateJourConakry } from "../utils/jour-conakry.js";
import { receveurIdsEnServiceAujourdHui } from "../services/activite-jour.js";
import { tenantId } from "./shared.js";

const router = Router();
const PERIODES_VALIDES = new Set(["7", "30", "90"]);
const EVENEMENTS_MAX = 10;

// Variation nulle (plutôt que fausse à 0 % ou 100 %) quand la référence n'a aucune activité.
function variationPct(actuel, precedent) {
  if (precedent <= 0) return null;
  return Math.round(((actuel - precedent) / precedent) * 100);
}

// Méthode du plus grand reste : garantit que les pourcentages arrondis totalisent exactement 100
// (section 5 : « pourcentages arrondis qui totalisent 100 »), ce qu'un arrondi indépendant par ligne
// ne garantit pas.
function arrondirPourcentages(valeurs) {
  const total = valeurs.reduce((somme, valeur) => somme + valeur, 0);
  if (total <= 0) return valeurs.map(() => 0);
  const bruts = valeurs.map((valeur) => (valeur / total) * 100);
  const arrondis = bruts.map(Math.floor);
  let reste = 100 - arrondis.reduce((somme, valeur) => somme + valeur, 0);
  const ordreParDecimale = bruts
    .map((valeur, index) => ({ index, decimale: valeur - Math.floor(valeur) }))
    .sort((gauche, droite) => droite.decimale - gauche.decimale);
  for (const { index } of ordreParDecimale) {
    if (reste <= 0) break;
    arrondis[index] += 1;
    reste -= 1;
  }
  return arrondis;
}

router.get("/dashboard", authenticate, authorize("dashboard"), async (request, response) => {
  const tenant = tenantId(request);
  const periodeParam = request.query.periode;
  if (periodeParam !== undefined && !PERIODES_VALIDES.has(String(periodeParam))) {
    throw new HttpError(400, "La période doit être 7, 30 ou 90 jours.", "PERIODE_INVALIDE");
  }
  const periodeJours = Number(periodeParam ?? 7);

  const now = new Date();
  const aujourdHui = dateJourConakry(now);
  const { start: debutJour, end: finJour } = bornesJourConakry(aujourdHui);
  const hier = dateJourConakry(new Date(debutJour.getTime() - 86_400_000));
  const { start: debutHier } = bornesJourConakry(hier);
  // Comparaison « vs hier » à LA MÊME HEURE (pas sur la journée d'hier entière), pour ne pas fausser la
  // variation tôt le matin : la borne de fin d'hier avance avec l'heure actuelle.
  const finHierMemeHeure = new Date(debutHier.getTime() + (now.getTime() - debutJour.getTime()));
  const debutPeriode = new Date(debutJour.getTime() - (periodeJours - 1) * 86_400_000);

  // Les réimpressions (DUPLICATA) ne sont jamais des lignes distinctes (duplicataCount n'est qu'un
  // compteur sur la vente d'origine, voir services/sales.js) : les totaux ci-dessous les excluent donc
  // déjà naturellement, en ne comptant qu'une fois chaque ligne Vente active (non annulée).
  const venteActiveBase = { transporteurId: tenant, annulation: null };

  const [
    transporteur,
    totalBus,
    busActifs,
    totalReceveurs,
    recettesAujourdHui,
    recettesHierMemeHeure,
    derniereSynchro,
    topBusGroups,
    ligneGroups,
  ] = await prisma.$transaction([
    prisma.transporteur.findUniqueOrThrow({ where: { id: tenant }, select: { nom: true } }),
    prisma.bus.count({ where: { transporteurId: tenant } }),
    prisma.bus.count({ where: { transporteurId: tenant, actif: true } }),
    prisma.utilisateur.count({ where: { transporteurId: tenant, role: "RECEVEUR", actif: true } }),
    prisma.vente.aggregate({
      where: { ...venteActiveBase, vendueAtClient: { gte: debutJour, lt: finJour } },
      _sum: { montantGnf: true },
      _count: true,
    }),
    prisma.vente.aggregate({
      where: { ...venteActiveBase, vendueAtClient: { gte: debutHier, lt: finHierMemeHeure } },
      _sum: { montantGnf: true },
    }),
    prisma.vente.aggregate({ where: { transporteurId: tenant }, _max: { recueAtServeur: true } }),
    prisma.vente.groupBy({
      by: ["busCode"],
      where: { ...venteActiveBase, vendueAtClient: { gte: debutJour, lt: finJour } },
      _sum: { montantGnf: true },
      _count: true,
      orderBy: { _sum: { montantGnf: "desc" } },
      take: 3,
    }),
    prisma.vente.groupBy({
      by: ["ligneNom"],
      where: { ...venteActiveBase, vendueAtClient: { gte: debutJour, lt: finJour } },
      _sum: { montantGnf: true },
      orderBy: { _sum: { montantGnf: "desc" } },
    }),
  ]);

  const receveursEnServiceIds = await receveurIdsEnServiceAujourdHui(prisma, tenant, { debutJour, finJour });

  const busInfos = await prisma.bus.findMany({
    where: { transporteurId: tenant, code: { in: topBusGroups.map((groupe) => groupe.busCode) } },
    select: { code: true, nom: true },
  });
  const nomBusParCode = new Map(busInfos.map((bus) => [bus.code, bus.nom]));
  const topBus = topBusGroups.map((groupe) => ({
    code: groupe.busCode,
    nom: nomBusParCode.get(groupe.busCode) ?? groupe.busCode,
    tickets: groupe._count,
    recettesGnf: groupe._sum.montantGnf ?? 0,
  }));

  const recettesDuJourGnf = recettesAujourdHui._sum.montantGnf ?? 0;
  const top4Lignes = ligneGroups.slice(0, 4);
  const autresLignesTotal = ligneGroups.slice(4).reduce((somme, groupe) => somme + (groupe._sum.montantGnf ?? 0), 0);
  const lignesDonut = [
    ...top4Lignes.map((groupe) => ({ ligne: groupe.ligneNom, recettesGnf: groupe._sum.montantGnf ?? 0 })),
    ...(autresLignesTotal > 0 ? [{ ligne: "Autres lignes", recettesGnf: autresLignesTotal }] : []),
  ];
  const pourcentagesDonut = arrondirPourcentages(lignesDonut.map((ligne) => ligne.recettesGnf));
  const repartitionRecettes = lignesDonut.map((ligne, index) => ({ ...ligne, pourcentage: pourcentagesDonut[index] }));

  // Regroupement par jour calendaire pour la courbe, poussé en SQL (generate_series + LEFT JOIN) afin
  // que les jours sans vente apparaissent à 0 (section 5) plutôt que d'être simplement absents.
  const evolutionRecettes = await prisma.$queryRaw`
    SELECT to_char(serie.jour, 'YYYY-MM-DD') AS cle, COALESCE(v."recettesGnf", 0)::int AS "recettesGnf"
    FROM generate_series(${debutPeriode}::date, ${debutJour}::date, interval '1 day') AS serie(jour)
    LEFT JOIN (
      SELECT date_trunc('day', "vendueAtClient") AS jour_vente, SUM("montantGnf")::int AS "recettesGnf"
      FROM "Vente"
      WHERE "transporteurId" = ${tenant}::uuid
        AND "vendueAtClient" >= ${debutPeriode}
        AND "vendueAtClient" < ${finJour}
        AND NOT EXISTS (SELECT 1 FROM "Annulation" WHERE "Annulation"."venteId" = "Vente".id)
      GROUP BY 1
    ) v ON v.jour_vente = serie.jour
    ORDER BY serie.jour
  `;

  // Activité récente : fusion de trois sources (ouvertures, clôtures avec leur écart, connexions
  // receveur) triée par horodatage, limitée après fusion (section 5 : 5 sur web, 4 sur mobile — géré
  // côté client, qui tronque cette même liste).
  const [servicesOuverts, servicesClotures, connexions] = await prisma.$transaction([
    prisma.service.findMany({
      where: { transporteurId: tenant, debutAt: { gte: debutJour, lt: finJour } },
      select: { debutAt: true, busCodeSnapshot: true, ligneNomSnapshot: true, receveur: { select: { nom: true } } },
      orderBy: { debutAt: "desc" },
      take: EVENEMENTS_MAX,
    }),
    prisma.service.findMany({
      where: { transporteurId: tenant, statut: "CLOTURE", finAt: { gte: debutJour, lt: finJour } },
      select: { finAt: true, busCodeSnapshot: true, ligneNomSnapshot: true, ecartGnf: true, receveur: { select: { nom: true } } },
      orderBy: { finAt: "desc" },
      take: EVENEMENTS_MAX,
    }),
    prisma.journalAudit.findMany({
      where: { transporteurId: tenant, action: "CONNEXION", createdAt: { gte: debutJour, lt: finJour } },
      select: { createdAt: true, acteur: { select: { nom: true } } },
      orderBy: { createdAt: "desc" },
      take: EVENEMENTS_MAX,
    }),
  ]);
  const activiteRecente = [
    ...servicesOuverts.map((service) => ({
      type: "TRAJET_OUVERT",
      at: service.debutAt,
      busCode: service.busCodeSnapshot,
      ligneNom: service.ligneNomSnapshot,
      receveur: service.receveur.nom,
    })),
    ...servicesClotures.map((service) => ({
      // Écart ≥ 0 → clôture normale ; écart < 0 → anomalie à signaler (section 5).
      type: service.ecartGnf >= 0 ? "TRAJET_CLOTURE" : "ECART_CONSTATE",
      at: service.finAt,
      busCode: service.busCodeSnapshot,
      ligneNom: service.ligneNomSnapshot,
      receveur: service.receveur.nom,
      ecartGnf: service.ecartGnf,
    })),
    ...connexions.map((connexion) => ({
      type: "RECEVEUR_CONNECTE",
      at: connexion.createdAt,
      receveur: connexion.acteur?.nom ?? null,
    })),
  ]
    .sort((gauche, droite) => droite.at.getTime() - gauche.at.getTime())
    .slice(0, EVENEMENTS_MAX)
    .map((evenement) => ({ ...evenement, at: evenement.at.toISOString() }));

  response.json({
    transporteur: { nom: transporteur.nom },
    dateServeur: now.toISOString(),
    derniereSynchroAt: derniereSynchro._max.recueAtServeur ? derniereSynchro._max.recueAtServeur.toISOString() : null,
    kpis: {
      busActifs,
      totalBus,
      receveursEnService: receveursEnServiceIds.size,
      totalReceveurs,
      recettesDuJourGnf,
      recettesVariationPct: variationPct(recettesDuJourGnf, recettesHierMemeHeure._sum.montantGnf ?? 0),
      ticketsVendusDuJour: recettesAujourdHui._count,
      prixMoyenGnf: recettesAujourdHui._count > 0 ? Math.round(recettesDuJourGnf / recettesAujourdHui._count) : 0,
    },
    evolutionRecettes,
    topBus,
    repartitionRecettes,
    activiteRecente,
    periode: periodeJours,
  });
});

export default router;
