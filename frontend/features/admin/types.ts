export type User = {
  id: string;
  nom: string;
  login: string;
  role: string;
  transporteurId: string | null;
  doitChangerMotDePasse: boolean;
};

export type Session = { utilisateur: User; accessToken: string };
export type Stop = { id?: string; nom: string; position: number | string };
export type Line = { id: string; nom: string; actif: boolean; reperes: Stop[] };
export type Bus = { id: string; code: string; nom: string; actif: boolean; versementAttenduGnf: number | null };
export type Account = {
  id: string; nom: string; login: string; role: string; actif: boolean;
  telephone?: string | null;
  // Bus attribué (receveurs seulement) : voir Utilisateur.busId, qui remplace la sélection de
  // montée/descente sur l'écran de vente — le receveur ouvre un trajet avec ce bus déjà fixé.
  busId?: string | null;
  busAttribue?: { id: string; code: string; nom: string } | null;
  // Receveurs seulement : même définition que le KPI "Receveurs en service" du tableau de bord
  // (voir backend/src/services/activite-jour.js), calculé à chaque lecture de GET /utilisateurs.
  enServiceAujourdHui?: boolean;
};
export type Device = { id: string; nom: string; prefixeTicket: string; actif: boolean; receveur?: Account | null };

// Un chauffeur n'a ni compte ni rôle (voir backend/src/services/chauffeurs.js) : statut et bus sont
// calculés par le serveur à chaque lecture, jamais stockés côté client ni côté base.
export type StatutChauffeur = "EN_POSTE" | "SANS_BUS" | "INACTIF";
export type Chauffeur = {
  id: string;
  nomComplet: string;
  telephone: string;
  // Assigné par le serveur à la création, jamais saisi (voir backend/src/routes/chauffeurs.js, nextMatricule).
  matricule: string;
  adresse: string | null;
  dateNaissance: string | null;
  numeroPermis: string | null;
  actif: boolean;
  statut: StatutChauffeur;
  bus: { id: string; code: string; nom: string } | null;
  depuisLe: string | null;
  createdAt: string;
};
export type CompteursChauffeurs = { tous: number; enPoste: number; sansBus: number; inactifs: number };
// Renvoyé par POST /chauffeurs/:id/attribution en cas de conflit (409) : de quoi afficher la
// confirmation avant/après du remplacement (section 4 du cahier des charges Équipe).
export type ConflitAttribution = {
  chauffeurActuelDuBus: { id: string; nomComplet: string } | null;
  busActuelDuChauffeur: { id: string; code: string; nom: string } | null;
};
export type Service = {
  id: string;
  sens: string;
  statut: string;
  debutAt: string;
  bus?: Bus;
  ligne?: Line;
  receveur?: Account;
};
export type Sale = {
  id: string;
  numeroTicket: string;
  montantGnf: number;
  troncons: number;
  ligneNom: string;
  busCode: string;
  receveurNom: string;
  // Nullables depuis le passage à la vente par boutons de prix (plus de montée/descente saisies) ;
  // les ventes antérieures gardent ces valeurs pour l'historique.
  destinationNom: string | null;
  vendueAtClient: string;
  annulation?: { motif: string } | null;
};
export type SaleDetail = Sale & {
  monteeNom: string | null;
  prixUnitaireGnf: number;
  sens: string;
  recueAtServeur: string;
};
export type ReportGroup = { cle: string; tickets: number; recettesGnf: number };
export type BusVariance = {
  busCode: string;
  recettesGnf: number;
  versementAttenduGnf: number;
  ecartGnf: number;
  ecartPct: number | null;
};
export type ActiveService = {
  busCode: string;
  ligneNom: string;
  receveur: string;
  debutAt: string;
  derniereVenteAt: string | null;
  minutesDepuisDerniereVente: number;
  silencieux: boolean;
};
export type Report = {
  total: {
    tickets: number;
    recettesGnf: number;
    ventesAnnulees: number;
    versementAttenduGnf: number;
    ecartGnf: number;
    recettesVariationPct: number | null;
    ticketsVariationPct: number | null;
  };
  parJour: ReportGroup[];
  parBus: ReportGroup[];
  parLigne: ReportGroup[];
  parReceveur: ReportGroup[];
  annulationsParReceveur: { receveur: string; annulations: number }[];
  ecartsParBus: BusVariance[];
  servicesActifs: ActiveService[];
};
export type AuditEvent = {
  id: string;
  createdAt: string;
  acteur?: { nom: string };
  action: string;
  entite: string;
  avant: unknown;
  apres: unknown;
};
export type SessionActive = {
  id: string;
  agentUtilisateur: string | null;
  adresseIp: string | null;
  createdAt: string;
  expireAt: string;
  remember: boolean;
  estSessionActuelle: boolean;
};
export type Carrier = { id: string; nom: string; actif: boolean };
// Vue consolidée multi-tenant (GET /transporteurs/stats, réservée ADMIN_PLATEFORME) : seule route de
// l'API qui agrège à travers tous les transporteurs. « silencieux » = actif sans aucune vente sur la
// période ; derniereVenteAt n'est, lui, jamais borné à la période (vrai signal d'activité).
export type PlatformCarrierStats = {
  id: string;
  nom: string;
  actif: boolean;
  busActifs: number;
  receveursActifs: number;
  tickets: number;
  recettesGnf: number;
  derniereVenteAt: string | null;
  silencieux: boolean;
};
export type PlatformStats = {
  periode: { du: string; au: string };
  global: { transporteursActifs: number; recettesTotalesGnf: number; ticketsVendus: number; servicesOuverts: number };
  transporteurs: PlatformCarrierStats[];
};
export type Tariff = { id: string; montantGnf: number; dateEffet: string; createdAt: string };

// Rapport journalier : instantané figé à la clôture de journée par le receveur (voir
// backend/prisma/schema.prisma, modèle RapportJournalier). La liste (GET /journees) ne renvoie que le
// résumé ; le détail (GET /journees/:id) ajoute ticketsParPrix et trajets, voir RapportJournalierDetail.
export type TicketsParPrixLigne = { montantGnf: number; tickets: number; sousTotalGnf: number };
export type TrajetRapport = {
  serviceId: string;
  ligneNom: string;
  terminus: string | null;
  sens: string;
  debutAt: string;
  finAt: string | null;
  ticketsParPrix: TicketsParPrixLigne[];
  totalAttenduGnf: number;
  especesCompteesGnf: number;
  ecartGnf: number;
};
export type RapportJournalierResume = {
  id: string;
  dateJour: string;
  busCodeSnapshot: string;
  receveurNomSnapshot: string;
  nombreTrajets: number;
  totalTickets: number;
  totalAttenduGnf: number;
  totalEspecesCompteesGnf: number;
  totalEcartGnf: number;
  clotureeAt: string;
};
export type RapportJournalierDetail = RapportJournalierResume & {
  ticketsParPrix: TicketsParPrixLigne[];
  trajets: TrajetRapport[];
};

// GET /dashboard (nouveau tableau de bord transporteur, section 5 du cahier des charges Équipe/Dashboard).
export type EvenementActiviteType = "TRAJET_OUVERT" | "TRAJET_CLOTURE" | "ECART_CONSTATE" | "RECEVEUR_CONNECTE";
export type EvenementActivite = {
  type: EvenementActiviteType;
  at: string;
  busCode?: string;
  ligneNom?: string;
  receveur: string | null;
  ecartGnf?: number;
};
export type TopBusJour = { code: string; nom: string; tickets: number; recettesGnf: number };
export type JourRecettes = { cle: string; recettesGnf: number };
export type LigneRecettes = { ligne: string; recettesGnf: number; pourcentage: number };
export type DashboardData = {
  transporteur: { nom: string };
  dateServeur: string;
  derniereSynchroAt: string | null;
  kpis: {
    busActifs: number;
    totalBus: number;
    receveursEnService: number;
    totalReceveurs: number;
    recettesDuJourGnf: number;
    recettesVariationPct: number | null;
    ticketsVendusDuJour: number;
    prixMoyenGnf: number;
  };
  evolutionRecettes: JourRecettes[];
  topBus: TopBusJour[];
  repartitionRecettes: LigneRecettes[];
  activiteRecente: EvenementActivite[];
  periode: number;
};

// La réponse API diffère selon la page admin sélectionnée ; ce type réunit tous les champs possibles
// (chacun optionnel) pour que l'accès à un champ soit vérifié par le compilateur plutôt que forcé par `as`.
export type AdminSectionData = {
  bus?: Bus[];
  lignes?: Line[];
  tarifs?: Tariff[];
  appareils?: Device[];
  services?: Service[];
  ventes?: Sale[];
  transporteurs?: Carrier[];
  evenements?: AuditEvent[];
  // Ancien tableau de bord détaillé par période, conservé sous la page "analyse" (voir shared/admin-utils.js).
  analyse?: Report;
  buses?: Bus[];
};
export type Data = Record<string, unknown>;
