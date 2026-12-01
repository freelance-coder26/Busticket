/**
 * Encapsule qrcode-generator pour n'exposer que ce dont le ticket a besoin : la matrice de modules
 * (vrai/faux), que l'on dessine nous-mêmes en carrés de 4 points dans le rendu du ticket (écran et
 * impression partagent donc exactement les mêmes pixels, voir construireTicket.js).
 */
import qrcodeGenerator from "qrcode-generator";

const MODULE_POINTS = 4;

/**
 * @param {string} payload Contenu à encoder (aucune donnée personnelle, voir cahier des charges).
 * @returns {{ taille: number, modules: boolean[][], largeurPoints: number }}
 */
export function construireMatriceQr(payload) {
  // Type 0 = la bibliothèque choisit automatiquement la plus petite version qui contient le payload.
  // Niveau de correction d'erreur L, comme exigé pour ce ticket.
  const qr = qrcodeGenerator(0, "L");
  qr.addData(payload);
  qr.make();
  const taille = qr.getModuleCount();
  const modules = [];
  for (let row = 0; row < taille; row += 1) {
    const ligne = [];
    for (let col = 0; col < taille; col += 1) ligne.push(qr.isDark(row, col));
    modules.push(ligne);
  }
  return { taille, modules, largeurPoints: taille * MODULE_POINTS };
}

export { MODULE_POINTS };
