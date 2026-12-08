// Une validation stricte rejette les champs inattendus avant tout accès aux données.
import { z } from "zod";
import { HttpError } from "./http-error.js";

export function parseBody(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({ champ: issue.path.join("."), message: issue.message }));
    const summary = details.map((issue) => `${issue.champ}: ${issue.message}`).join("; ");
    throw new HttpError(400, summary, "DONNEES_INVALIDES", details);
  }
  return result.data;
}

export const idSchema = z.string().uuid("identifiant invalide");
export const nomSchema = z.string().trim().min(1).max(120);
export const montantSchema = z.number().int().positive().safe();
// Le compte receveur n'impose aucun format de téléphone (champ libre existant, hors périmètre de cette
// validation) : le chauffeur, nouveau, applique donc directement le format guinéen standard,
// ex. « +224 623 90 41 18 » (espacement libre, 9 chiffres après l'indicatif, débutant par 6).
export const telephoneGuineenSchema = z
  .string()
  .trim()
  .regex(/^\+224\s?6\d{2}(\s?\d{2}){3}$/, "Le téléphone doit être au format +224 6XX XX XX XX.");
// Date calendaire (AAAA-MM-JJ) sans heure, utilisée pour les bornes d'une attribution chauffeur ↔ bus
// (voir services/chauffeurs.js : la notion d'heure n'existe pas pour ce cahier des charges).
export const dateJourSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La date doit être au format AAAA-MM-JJ.");
// Adresse et numéro de permis du chauffeur : champs libres facultatifs, sans format imposé (pas de
// nomenclature guinéenne standard pour un numéro de permis, à la différence du téléphone).
export const adresseSchema = z.string().trim().min(1).max(200);
export const numeroPermisSchema = z.string().trim().min(1).max(40);
// Date de naissance du chauffeur (AAAA-MM-JJ) : seule contrainte imposée, être dans le passé — aucun
// âge minimal demandé (hors périmètre métier).
export const dateNaissanceSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La date de naissance doit être au format AAAA-MM-JJ.")
  .refine((value) => new Date(`${value}T00:00:00.000Z`).getTime() < Date.now(), "La date de naissance doit être dans le passé.");

// Mots de passe triviaux refusés en plus de la longueur minimale (voir POST /auth/changer-mot-de-passe,
// seule route où une personne choisit elle-même son mot de passe — les mots de passe provisoires sont
// eux toujours générés par le serveur, voir utils/generate-password.js). Liste volontairement courte :
// la longueur minimale de 8 caractères reste la protection principale.
const MOTS_DE_PASSE_TRIVIAUX = new Set([
  "12345678", "123456789", "1234567890", "00000000", "11111111",
  "password", "motdepasse", "azertyuiop", "qwertyuiop",
]);

// Refuse un mot de passe identique (insensible à la casse) à l'identifiant de connexion, ou présent
// dans la liste de mots de passe triviaux ci-dessus. Retourne un message d'erreur, ou null si valide.
export function motDePasseTropFaible(motDePasse, login) {
  const normalise = motDePasse.trim().toLowerCase();
  if (normalise === login.trim().toLowerCase()) {
    return "Le mot de passe ne peut pas être identique à votre identifiant.";
  }
  if (MOTS_DE_PASSE_TRIVIAUX.has(normalise)) {
    return "Ce mot de passe est trop simple, choisissez-en un autre.";
  }
  return null;
}
