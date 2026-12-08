// Identifiant de connexion généré par le serveur, jamais saisi par la personne qui crée le compte
// (même logique que le mot de passe, voir generate-password.js). Un identifiant séquentiel (ex.
// REC-0001) serait trivialement deviné ; comme le verrouillage de compte se déclenche par login après
// 5 échecs (voir routes/auth.js), un identifiant prévisible permettrait de verrouiller tous les
// comptes d'un coup. Tout en minuscules : la comparaison du login est sensible à la casse
// (routes/auth.js, where: { login }) et un clavier mobile met souvent une majuscule automatique en
// début de champ.
import { randomInt } from "node:crypto";

// Sans caractères ambigus à l'oral/à l'écran : ni l/o (lettres) ni 0/1 (chiffres).
const LETTRES = "abcdefghijkmnpqrstuvwxyz";
const CHIFFRES = "23456789";

const PREFIXES = Object.freeze({
  TRANSPORTEUR: "tra",
  GESTIONNAIRE: "ges",
  RECEVEUR: "rec",
  CONTROLEUR: "ctl",
});

function suffixeAleatoire() {
  let suffixe = "";
  for (let i = 0; i < 5; i += 1) suffixe += LETTRES[randomInt(LETTRES.length)];
  for (let i = 0; i < 2; i += 1) suffixe += CHIFFRES[randomInt(CHIFFRES.length)];
  return suffixe;
}

// `db` doit être le client de la transaction qui écrira ensuite (même motif que nextMatricule dans
// routes/chauffeurs.js) : la vérification d'unicité doit voir l'état déjà écrit par cette même
// transaction. Un nouvel essai en cas de collision (quasi jamais : ~24^5×8^2 ≈ 510 millions de
// combinaisons possibles par préfixe), jamais un identifiant dérivé d'une tentative précédente.
export async function generateLogin(db, role) {
  const prefixe = PREFIXES[role];
  if (!prefixe) throw new Error(`Rôle sans préfixe de login : ${role}`);
  for (let tentative = 0; tentative < 10; tentative += 1) {
    const candidat = `${prefixe}-${suffixeAleatoire()}`;
    // eslint-disable-next-line no-await-in-loop
    const conflit = await db.utilisateur.findFirst({ where: { login: candidat }, select: { id: true } });
    if (!conflit) return candidat;
  }
  throw new Error("Impossible de générer un identifiant unique après plusieurs tentatives.");
}
