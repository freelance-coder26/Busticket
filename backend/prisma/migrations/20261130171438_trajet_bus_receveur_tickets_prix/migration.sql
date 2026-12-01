-- AlterTable
ALTER TABLE "Utilisateur" ADD COLUMN     "busId" UUID;

-- AlterTable
ALTER TABLE "Vente" ALTER COLUMN "monteeNom" DROP NOT NULL,
ALTER COLUMN "destinationNom" DROP NOT NULL,
ALTER COLUMN "monteeRepereId" DROP NOT NULL,
ALTER COLUMN "destinationRepereId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Utilisateur_transporteurId_busId_idx" ON "Utilisateur"("transporteurId", "busId");

-- AddForeignKey
ALTER TABLE "Utilisateur" ADD CONSTRAINT "Utilisateur_busId_fkey" FOREIGN KEY ("busId") REFERENCES "Bus"("id") ON DELETE SET NULL ON UPDATE CASCADE;
