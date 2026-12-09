-- CreateTable
CREATE TABLE "MiseAJourApp" (
    "id" UUID NOT NULL,
    "plateforme" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "contenu" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MiseAJourApp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MiseAJourApp_plateforme_createdAt_idx" ON "MiseAJourApp"("plateforme", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MiseAJourApp_plateforme_version_key" ON "MiseAJourApp"("plateforme", "version");
