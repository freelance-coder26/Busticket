// Pagination partagée par les routes qui exposent des listes à forte croissance (ventes, journal d'audit),
// pour ne plus dupliquer le même calcul de page/limite dans chaque fichier de route.
export function parsePagination(query, { defaultLimit }) {
  const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.limit ?? String(defaultLimit), 10) || defaultLimit));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}
