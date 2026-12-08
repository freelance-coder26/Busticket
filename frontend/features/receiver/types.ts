// Types partagés par l'app receveur (app/receveur/page.tsx et les écrans qu'elle compose), centralisés
// ici comme features/admin/types.ts l'est pour l'espace transporteur.
export type Stop = { id: string; nom: string; position: number };
export type Terminus = { sens: "ALLER" | "RETOUR"; nom: string };
export type LigneDisponible = { id: string; nom: string; actif: boolean; reperes: Stop[]; termini: Terminus[] };
export type ReceiverSession = {
  utilisateur: { id: string; nom: string; login: string; role: string; transporteurId: string | null; doitChangerMotDePasse: boolean };
  accessToken: string;
};
export type Configuration = {
  service: {
    id: string;
    statut: "OUVERT" | "TERMINE" | "CLOTURE";
    sens: "ALLER" | "RETOUR";
    debutAt: string;
    bus: { id: string; code: string; nom: string };
    // terminus est dérivé côté serveur des repères + du sens (voir backend/src/routes/services.js) :
    // aucune nouvelle colonne, les repères eux-mêmes ne servent plus qu'à l'affichage du terminus
    // et à un usage GPS/admin futur (voir livraison, « devenu inutilisé »).
    ligne: { nom: string; reperes: Stop[]; terminus: string | null };
    receveur: { id: string; nom: string; login: string };
    transporteur?: { nom: string };
    appareil: { id: string; prefixeTicket: string } | null;
  };
  tarif: { montantGnf: number };
  // Nombre de boutons de prix (1 à N tronçons) : un paramètre serveur, jamais codé en dur ici.
  maxTroncons: number;
};
export type DonneesVente = {
  clientVenteId: string;
  numeroTicket: string;
  serviceId: string;
  appareilId: string;
  busCode: string;
  troncons: number;
  prixUnitaireGnf: number;
  montantGnf: number;
  vendueAtClient: string;
  duplicataCount: number;
};
export type StoredSale = {
  data: DonneesVente;
  status: "PENDING" | "SYNCED" | "REJECTED";
  message: string | null;
  serverResult?: { ecartHorlogeImportant?: boolean; ecartHorlogeMs?: number } | null;
  duplicateCount?: number;
};
export type NewSaleInput = {
  clientVenteId: string;
  serviceId: string;
  appareilId: string;
  busCode: string;
  // Distingue le numéro de ticket généré par cet appareil de celui d'un autre appareil utilisé sur
  // le même bus le même jour (voir Appareil.prefixeTicket côté serveur, backend/src/services/sales.js).
  prefixeAppareil: string;
  troncons: number;
  prixUnitaireGnf: number;
  montantGnf: number;
  vendueAtClient: string;
};
export type ReceiverStore = {
  listConfigurations(): Promise<Configuration[]>;
  getConfiguration(serviceId: string): Promise<Configuration | null>;
  saveConfiguration(configuration: Configuration): Promise<void>;
  getSales(serviceId?: string): Promise<StoredSale[]>;
  getPendingSales(): Promise<unknown[]>;
  countUnsyncedSales(serviceId: string): Promise<number>;
  createSale(input: NewSaleInput): Promise<StoredSale>;
  retrySale(clientVenteId: string): Promise<void>;
  recordDuplicatePrint(clientVenteId: string): Promise<number>;
  peekNextTicketNumber(busCode: string, prefixeAppareil: string, vendueAtClient: string): Promise<{ jour: string; compteur: string; numeroTicket: string }>;
  saveRapportJournalier(rapport: RapportJournalier): Promise<void>;
  getLatestRapportJournalier(): Promise<RapportJournalier | null>;
};
// Une ligne du compte de clôture : « 2 000 x 12 = 24 000 », voir backend/src/services/services.js
// (ticketsParPrixDuService), toujours recalculée à partir des tickets enregistrés, jamais saisie.
export type TicketsParPrixLigne = { montantGnf: number; tickets: number; sousTotalGnf: number };
// Ce que l'écran de compte affiche avant confirmation (GET /services/:id/compte-cloture) : lecture
// seule, rejouable sans effet de bord tant que la clôture n'est pas confirmée.
export type CompteCloture = { ticketsParPrix: TicketsParPrixLigne[]; totalAttenduGnf: number };
// Détail figé d'un trajet dans le rapport journalier (voir RapportJournalier.trajets côté backend).
export type TrajetRapport = {
  serviceId: string;
  ligneNom: string;
  terminus: string | null;
  sens: "ALLER" | "RETOUR";
  debutAt: string;
  finAt: string | null;
  ticketsParPrix: TicketsParPrixLigne[];
  totalAttenduGnf: number;
  especesCompteesGnf: number;
  ecartGnf: number;
};
// Instantané figé d'une journée (voir backend/prisma/schema.prisma, modèle RapportJournalier) : une
// fois reçu, plus jamais recalculé côté client, même affiché à nouveau depuis le cache hors ligne.
export type RapportJournalier = {
  id: string;
  dateJour: string;
  receveurNomSnapshot: string;
  busCodeSnapshot: string;
  nombreTrajets: number;
  totalTickets: number;
  totalAttenduGnf: number;
  totalEspecesCompteesGnf: number;
  totalEcartGnf: number;
  ticketsParPrix: TicketsParPrixLigne[];
  trajets: TrajetRapport[];
};
// Réponse de GET /journees/etat : ce que l'écran « Clôturer la journée » affiche pour activer ou non
// son bouton (voir backend/src/services/journees.js, etatJournee).
export type EtatJournee = { peutCloturer: boolean; code: string | null; raison: string | null; dateJour: string | null; trajetsEligibles: number };
// Ce que l'écran de vente prépare après un appui sur un bouton de prix, avant toute validation :
// rien n'est encore enregistré ni consommé (voir cahier des charges, section APERÇU DU TICKET). Le
// numéro affiché est un numéro provisoire (peekNextTicketNumber, lecture seule) : il n'est fixé
// pour de vrai que dans la transaction atomique de createSale, à la validation.
export type VenteEnPreparation = {
  troncons: number;
  montantGnf: number;
  vendueAtClient: string;
  numeroTicketProvisoire: string;
  jour: string;
  compteur: string;
};
