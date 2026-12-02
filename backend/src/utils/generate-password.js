// Mot de passe temporaire généré par le serveur (voir routes/transporteurs.js et routes/utilisateurs.js) :
// jamais choisi par la personne qui crée le compte, pour qu'un mot de passe faible ou réutilisé ne
// soit jamais imposé à un tiers. Alphabet sans caractères ambigus (0/O, 1/l/I) puisqu'il doit souvent
// être lu ou dicté à l'oral avant que le titulaire ne le change à sa première connexion.
import { randomInt } from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

export function generatePassword(length = 10) {
  let password = "";
  for (let i = 0; i < length; i += 1) {
    password += ALPHABET[randomInt(ALPHABET.length)];
  }
  return password;
}
