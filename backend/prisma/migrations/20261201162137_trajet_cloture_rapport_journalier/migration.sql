-- AlterEnum
ALTER TYPE "ServiceStatus" ADD VALUE 'CLOTURE';

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "ecartGnf" INTEGER,
ADD COLUMN     "especesCompteesGnf" INTEGER,
ADD COLUMN     "rapportJournalierId" UUID,
ADD COLUMN     "totalAttenduGnf" INTEGER;

-- CreateTable
CREATE TABLE "RapportJournalier" (
    "id" UUID NOT NULL,
    "transporteurId" UUID NOT NULL,
    "receveurId" UUID NOT NULL,
    "busId" UUID NOT NULL,
    "dateJour" TEXT NOT NULL,
    "receveurNomSnapshot" TEXT NOT NULL,
    "busCodeSnapshot" TEXT NOT NULL,
    "nombreTrajets" INTEGER NOT NULL,
    "totalTickets" INTEGER NOT NULL,
    "totalAttenduGnf" INTEGER NOT NULL,
    "totalEspecesCompteesGnf" INTEGER NOT NULL,
    "totalEcartGnf" INTEGER NOT NULL,
    "ticketsParPrix" JSONB NOT NULL,
    "trajets" JSONB NOT NULL,
    "clotureeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clotureeParId" UUID NOT NULL,

    CONSTRAINT "RapportJournalier_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RapportJournalier_transporteurId_dateJour_idx" ON "RapportJournalier"("transporteurId", "dateJour");

-- CreateIndex
CREATE INDEX "RapportJournalier_transporteurId_busId_idx" ON "RapportJournalier"("transporteurId", "busId");

-- CreateIndex
CREATE UNIQUE INDEX "RapportJournalier_transporteurId_receveurId_dateJour_key" ON "RapportJournalier"("transporteurId", "receveurId", "dateJour");

-- CreateIndex
CREATE INDEX "Service_rapportJournalierId_idx" ON "Service"("rapportJournalierId");

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_rapportJournalierId_fkey" FOREIGN KEY ("rapportJournalierId") REFERENCES "RapportJournalier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RapportJournalier" ADD CONSTRAINT "RapportJournalier_transporteurId_fkey" FOREIGN KEY ("transporteurId") REFERENCES "Transporteur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RapportJournalier" ADD CONSTRAINT "RapportJournalier_receveurId_fkey" FOREIGN KEY ("receveurId") REFERENCES "Utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RapportJournalier" ADD CONSTRAINT "RapportJournalier_clotureeParId_fkey" FOREIGN KEY ("clotureeParId") REFERENCES "Utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RapportJournalier" ADD CONSTRAINT "RapportJournalier_busId_fkey" FOREIGN KEY ("busId") REFERENCES "Bus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
