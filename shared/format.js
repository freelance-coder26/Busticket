/**
 * Formatage pur, sans dépendance, partagé par l'admin web et l'application receveur (impression de
 * ticket incluse) : un seul endroit pour la règle "comment afficher un montant GNF" ou "comment couper
 * une ligne de texte trop longue", pour que les deux ne divergent jamais silencieusement.
 */

// Intl.NumberFormat("fr-FR") insère un espace fine (U+202F) ou insécable (U+00A0) selon l'environnement
// JS ; les deux sont remplacées par un espace ASCII ordinaire pour un rendu fiable partout (HTML, canvas,
// texte ESC/POS encodé en PC858).
export function formatGnf(amount) {
  if (!Number.isSafeInteger(amount)) {
    throw new TypeError("Le montant GNF doit être un entier sûr.");
  }
  return `${new Intl.NumberFormat("fr-FR").format(amount).replace(/[  ]/g, " ")} GNF`;
}

/** Découpe un mot ou une phrase en plusieurs lignes de `columns` caractères, sans jamais dépasser. */
export function wrapLines(text, columns) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    let remaining = word;
    while (remaining.length > columns) {
      if (line) {
        lines.push(line);
        line = "";
      }
      lines.push(remaining.slice(0, columns));
      remaining = remaining.slice(columns);
    }
    if (line && line.length + remaining.length + 1 > columns) {
      lines.push(line);
      line = remaining;
    } else {
      line = line ? `${line} ${remaining}` : remaining;
    }
  }
  if (line) lines.push(line);
  return lines;
}
