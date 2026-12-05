-- #llm-budget: each organisation's daily LLM allowance (in money), the stored price of each model, and the
-- per-call usage ledger charged against it. Defaults are placeholders: super admins set the real values.

-- CreateEnum
CREATE TYPE "LlmUsageStatus" AS ENUM ('reserved', 'settled', 'released');

-- CreateTable
CREATE TABLE "LlmBudgetSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "freeDailyMicroUsd" INTEGER,
    "paidDailyMicroUsd" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "LlmBudgetSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LlmModelRate" (
    "model" TEXT NOT NULL,
    "inputUsdPerMillion" DECIMAL(12,4) NOT NULL,
    "outputUsdPerMillion" DECIMAL(12,4) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "LlmModelRate_pkey" PRIMARY KEY ("model")
);

-- CreateTable
CREATE TABLE "LlmBudgetChange" (
    "id" TEXT NOT NULL,
    "changedById" TEXT,
    "subject" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LlmBudgetChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LlmUsage" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "purpose" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "userId" TEXT,
    "agentId" TEXT,
    "ideaId" TEXT,
    "status" "LlmUsageStatus" NOT NULL DEFAULT 'reserved',
    "reservedMicroUsd" INTEGER NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "inputUsdPerMillion" DECIMAL(12,4) NOT NULL,
    "outputUsdPerMillion" DECIMAL(12,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "LlmUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LlmBudgetChange_createdAt_idx" ON "LlmBudgetChange"("createdAt");

-- CreateIndex
CREATE INDEX "LlmUsage_organisationId_day_idx" ON "LlmUsage"("organisationId", "day");

-- CreateIndex
CREATE INDEX "LlmUsage_day_idx" ON "LlmUsage"("day");

-- CreateIndex
CREATE INDEX "LlmUsage_ideaId_idx" ON "LlmUsage"("ideaId");

-- AddForeignKey
ALTER TABLE "LlmUsage" ADD CONSTRAINT "LlmUsage_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LlmUsage" ADD CONSTRAINT "LlmUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LlmUsage" ADD CONSTRAINT "LlmUsage_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Placeholder defaults (set the real values in /superadmin/llm): $0.50 a day for a free organisation, $1.00 for a
-- paying one, and claude-sonnet-5-5 at $3 per million input tokens and $15 per million output tokens.
INSERT INTO "LlmBudgetSettings" ("id", "freeDailyMicroUsd", "paidDailyMicroUsd", "updatedAt")
VALUES ('default', 500000, 1000000, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "LlmModelRate" ("model", "inputUsdPerMillion", "outputUsdPerMillion", "updatedAt")
VALUES ('claude-sonnet-5-5', 3.0000, 15.0000, CURRENT_TIMESTAMP)
ON CONFLICT ("model") DO NOTHING;
