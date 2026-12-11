-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "ProgramOrigin" AS ENUM ('EXTRACTED', 'USER');

-- CreateEnum
CREATE TYPE "AiUsageKind" AS ENUM ('IMPORT', 'CHAT');

-- AlterTable
ALTER TABLE "Appliance" ADD COLUMN     "cyclesPerWeek" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "selectedProgramId" TEXT;

-- CreateTable
CREATE TABLE "ManualDocument" (
    "id" TEXT NOT NULL,
    "applianceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "pageCount" INTEGER NOT NULL,
    "embeddingModel" TEXT,
    "status" "DocumentStatus" NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManualDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManualChunk" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "index" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "embedding" REAL[],

    CONSTRAINT "ManualChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplianceProgram" (
    "id" TEXT NOT NULL,
    "applianceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "energyKwh" DECIMAL(6,3),
    "durationMin" INTEGER,
    "sourcePages" INTEGER[],
    "quote" TEXT NOT NULL DEFAULT '',
    "origin" "ProgramOrigin" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplianceProgram_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "AiUsageKind" NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ManualDocument_applianceId_idx" ON "ManualDocument"("applianceId");

-- CreateIndex
CREATE INDEX "ManualChunk_documentId_idx" ON "ManualChunk"("documentId");

-- CreateIndex
CREATE INDEX "ApplianceProgram_applianceId_idx" ON "ApplianceProgram"("applianceId");

-- CreateIndex
CREATE INDEX "AiUsage_userId_kind_createdAt_idx" ON "AiUsage"("userId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsage_createdAt_idx" ON "AiUsage"("createdAt");

-- AddForeignKey
ALTER TABLE "ManualDocument" ADD CONSTRAINT "ManualDocument_applianceId_fkey" FOREIGN KEY ("applianceId") REFERENCES "Appliance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManualChunk" ADD CONSTRAINT "ManualChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ManualDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplianceProgram" ADD CONSTRAINT "ApplianceProgram_applianceId_fkey" FOREIGN KEY ("applianceId") REFERENCES "Appliance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Full-text search over chunk text (hybrid retrieval).
CREATE INDEX "ManualChunk_text_fts_idx" ON "ManualChunk" USING GIN (to_tsvector('simple', text));
