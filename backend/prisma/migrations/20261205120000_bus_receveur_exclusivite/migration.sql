-- Index partiels (non exprimables dans schema.prisma), même motif que AttributionChauffeur_busId_en_cours_key :
-- ils garantissent au niveau base ce que routes/utilisateurs.js (assertBusAvailable) et
-- routes/appareils.js (assertReceiverAvailable) vérifient déjà en applicatif. Le contrôle applicatif
-- reste pour un message d'erreur métier propre dans le cas normal (séquentiel) ; l'index couvre la
-- course entre deux requêtes concurrentes, que le contrôle seul ne peut pas empêcher.
CREATE UNIQUE INDEX "Utilisateur_busId_receveur_actif_key" ON "Utilisateur"("busId") WHERE "role" = 'RECEVEUR' AND "actif" = true AND "busId" IS NOT NULL;
CREATE UNIQUE INDEX "Appareil_receveurId_actif_key" ON "Appareil"("receveurId") WHERE "actif" = true AND "receveurId" IS NOT NULL;
