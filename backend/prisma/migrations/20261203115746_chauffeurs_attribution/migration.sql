-- CreateTable
CREATE TABLE "Chauffeur" (
    "id" UUID NOT NULL,
    "transporteurId" UUID NOT NULL,
    "nomComplet" TEXT NOT NULL,
    "telephone" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Chauffeur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttributionChauffeur" (
    "id" UUID NOT NULL,
    "chauffeurId" UUID NOT NULL,
    "busId" UUID NOT NULL,
    "dateDebut" DATE NOT NULL,
    "dateFin" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttributionChauffeur_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Chauffeur_transporteurId_actif_idx" ON "Chauffeur"("transporteurId", "actif");

-- CreateIndex
CREATE INDEX "AttributionChauffeur_chauffeurId_dateFin_idx" ON "AttributionChauffeur"("chauffeurId", "dateFin");

-- CreateIndex
CREATE INDEX "AttributionChauffeur_busId_dateFin_idx" ON "AttributionChauffeur"("busId", "dateFin");

-- AddForeignKey
ALTER TABLE "Chauffeur" ADD CONSTRAINT "Chauffeur_transporteurId_fkey" FOREIGN KEY ("transporteurId") REFERENCES "Transporteur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributionChauffeur" ADD CONSTRAINT "AttributionChauffeur_chauffeurId_fkey" FOREIGN KEY ("chauffeurId") REFERENCES "Chauffeur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributionChauffeur" ADD CONSTRAINT "AttributionChauffeur_busId_fkey" FOREIGN KEY ("busId") REFERENCES "Bus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Index partiels (non exprimables dans schema.prisma) : au plus une attribution EN COURS
-- (dateFin IS NULL) par bus et par chauffeur à la fois. C'est ce qui garantit, au niveau base, qu'un
-- bus n'a jamais deux chauffeurs courants ni un chauffeur deux bus courants (voir services/chauffeurs.js
-- pour le contrôle applicatif équivalent, posé en plus pour un message d'erreur métier propre).
CREATE UNIQUE INDEX "AttributionChauffeur_busId_en_cours_key" ON "AttributionChauffeur"("busId") WHERE "dateFin" IS NULL;
CREATE UNIQUE INDEX "AttributionChauffeur_chauffeurId_en_cours_key" ON "AttributionChauffeur"("chauffeurId") WHERE "dateFin" IS NULL;

-- dateFin est EXCLUSIVE (valable de dateDebut inclus à dateFin exclu) : elle ne peut donc jamais
-- précéder dateDebut, et une durée nulle (même jour) n'a pas de sens pour une ligne qui doit rester
-- en base (voir services/chauffeurs.js : ce cas est supprimé plutôt que clôturé).
ALTER TABLE "AttributionChauffeur" ADD CONSTRAINT "AttributionChauffeur_dateFin_apres_dateDebut_check" CHECK ("dateFin" IS NULL OR "dateFin" > "dateDebut");
