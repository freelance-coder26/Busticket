/**
 * Source unique de vérité du contenu d'un ticket. Ni l'aperçu écran (TicketPreview.tsx) ni
 * l'impression (printer/raster-ticket.js) ne recalculent quoi que ce soit : les deux se contentent
 * de dessiner EXACTEMENT ce que cette fonction pure a produit, pour garantir qu'ils sont identiques.
 *
 * La mise en page du ticket réserve une marge blanche de 20 points de chaque côté sur une largeur
 * totale de 384 points : la zone utile fait donc 344 points, découpée en 28 colonnes de 12 points.
 * Aucune ligne de texte ne doit dépasser cette largeur de 28 caractères (police à chasse fixe).
 */
export const LARGEUR_TOTALE_POINTS = 384;
export const MARGE_POINTS = 20;
export const ZONE_UTILE_POINTS = LARGEUR_TOTALE_POINTS - 2 * MARGE_POINTS; // 344
export const COLONNE_POINTS = 12;
export const COLONNES = Math.floor(ZONE_UTILE_POINTS / COLONNE_POINTS); // 28

function formatGnf(montant) {
  if (!Number.isSafeInteger(montant)) throw new TypeError("Le montant GNF doit être un entier sûr.");
  return `${new Intl.NumberFormat("fr-FR").format(montant).replace(/[  ]/g, " ")} GNF`;
}

/** Tronque proprement une ligne à `colonnes` caractères maximum (jamais de dépassement). */
function tronquer(texte, colonnes = COLONNES) {
  const valeur = String(texte);
  return valeur.length > colonnes ? valeur.slice(0, colonnes) : valeur;
}

/** Découpe un mot ou une phrase en plusieurs lignes de `colonnes` caractères, sans jamais dépasser. */
function envelopper(texte, colonnes = COLONNES) {
  const mots = String(texte).split(/\s+/).filter(Boolean);
  const lignes = [];
  let ligne = "";
  for (const mot of mots) {
    let reste = mot;
    while (reste.length > colonnes) {
      if (ligne) { lignes.push(ligne); ligne = ""; }
      lignes.push(reste.slice(0, colonnes));
      reste = reste.slice(colonnes);
    }
    if (ligne && ligne.length + reste.length + 1 > colonnes) {
      lignes.push(ligne);
      ligne = reste;
    } else {
      ligne = ligne ? `${ligne} ${reste}` : reste;
    }
  }
  if (ligne) lignes.push(ligne);
  return lignes;
}

/**
 * @param {object} donnees
 * @param {string} donnees.transporteurNom
 * @param {string} donnees.busCode
 * @param {string} donnees.numeroTicket Format {codeBus}-{AAAAMMJJ}-{compteur sur 4 chiffres}.
 * @param {string} donnees.jour AAAAMMJJ (heure de Conakry), repris du numéro de ticket pour le QR code.
 * @param {string} donnees.compteur Compteur sur 4 chiffres, repris du numéro de ticket pour le QR code.
 * @param {string} donnees.ligneNom
 * @param {string} donnees.terminus
 * @param {number} donnees.troncons
 * @param {number} donnees.tarifUnitaireGnf
 * @param {number} donnees.montantGnf
 * @param {string} donnees.dateAffichage JJ/MM/AAAA, déjà converti en heure de Conakry par l'appelant.
 * @param {string} donnees.heureAffichage HH:MM, déjà converti en heure de Conakry par l'appelant.
 * @param {string} donnees.receveurCode
 * @param {string} [donnees.qrPayload] Par défaut reconstruit depuis les autres champs.
 * @param {boolean} [donnees.duplicata]
 * @param {number} [donnees.duplicataCount]
 */
export function construireTicket(donnees) {
  const {
    transporteurNom, busCode, numeroTicket, jour, compteur, ligneNom, terminus,
    troncons, tarifUnitaireGnf, montantGnf, dateAffichage, heureAffichage,
    receveurCode, qrPayload, duplicata = false, duplicataCount = 0,
  } = donnees;

  if (!Number.isSafeInteger(troncons) || troncons <= 0) {
    throw new RangeError("Le nombre de tronçons doit être un entier positif.");
  }
  if (montantGnf !== troncons * tarifUnitaireGnf) {
    throw new RangeError("Le montant du ticket ne correspond pas à tronçons × tarif unitaire.");
  }

  // Règle explicite du cahier des charges : 20 caractères maximum pour « {ligne} - {terminus} »,
  // puis préfixé de « Trajet: » (8 caractères) → 28 caractères au total, jamais plus.
  const trajetCourt = tronquer(`${ligneNom} - ${terminus}`, COLONNES - "Trajet: ".length);

  return {
    numeroTicket,
    duplicata,
    duplicataCount,
    ligneDuplicata: duplicata ? tronquer(`*** DUPLICATA (${duplicataCount}) ***`) : null,
    lignesEnTete: [
      tronquer(`Transp.: ${transporteurNom}`),
      tronquer(`Bus: ${busCode}`),
    ],
    // La numérotation du ticket n'est jamais tronquée (identifiant unique) : elle est plutôt
    // répartie sur plusieurs lignes de 28 colonnes si elle ne tient pas sur une seule.
    lignesTicketNumero: envelopper(`TICKET N° ${numeroTicket}`),
    ligneDate: dateAffichage,
    ligneHeure: heureAffichage,
    ligneTrajet: `Trajet: ${trajetCourt}`,
    ligneTroncons: tronquer(`Tronçons: ${troncons} x ${formatGnf(tarifUnitaireGnf)}`),
    total: { label: "TOTAL", montant: formatGnf(montantGnf) },
    qrPayload: qrPayload ?? `MGB|${busCode}|${jour}|${compteur}|L${ligneNom}|${montantGnf}`,
    piedDroite: [
      tronquer(`Receveur: ${receveurCode}`),
      "Payé en espèces",
      "Bon voyage !",
    ],
  };
}
