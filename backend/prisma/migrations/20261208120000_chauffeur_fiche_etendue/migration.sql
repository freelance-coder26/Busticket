-- AlterTable
ALTER TABLE "Chauffeur" ADD COLUMN "matricule" TEXT;
ALTER TABLE "Chauffeur" ADD COLUMN "adresse" TEXT;
ALTER TABLE "Chauffeur" ADD COLUMN "dateNaissance" DATE;
ALTER TABLE "Chauffeur" ADD COLUMN "numeroPermis" TEXT;

-- Backfill : attribue un matricule séquentiel (CH-0001, CH-0002…) aux chauffeurs déjà existants, par
-- ordre de création et par transporteur, avant de rendre la colonne obligatoire.
WITH numerotes AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "transporteurId" ORDER BY "createdAt") AS position
  FROM "Chauffeur"
)
UPDATE "Chauffeur"
SET "matricule" = 'CH-' || LPAD(numerotes.position::text, 4, '0')
FROM numerotes
WHERE "Chauffeur"."id" = numerotes."id";

ALTER TABLE "Chauffeur" ALTER COLUMN "matricule" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Chauffeur_transporteurId_matricule_key" ON "Chauffeur"("transporteurId", "matricule");
