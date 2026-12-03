// Un receveur est « en service » le jour J s'il a un trajet ouvert (peu importe quand il a commencé)
// ou au moins un ticket vendu ce jour-là. Partagé par le tableau de bord (KPI « Receveurs en service »)
// et la page Équipe (colonne « Aujourd'hui ») pour qu'ils affichent toujours le même chiffre
// (section 4 et 5 du cahier des charges : « même définition que le KPI »).
export async function receveurIdsEnServiceAujourdHui(db, tenant, { debutJour, finJour }) {
  const services = await db.service.findMany({
    where: {
      transporteurId: tenant,
      receveur: { actif: true },
      OR: [
        { statut: "OUVERT" },
        { ventes: { some: { vendueAtClient: { gte: debutJour, lt: finJour }, annulation: null } } },
      ],
    },
    select: { receveurId: true },
    distinct: ["receveurId"],
  });
  return new Set(services.map((service) => service.receveurId));
}
