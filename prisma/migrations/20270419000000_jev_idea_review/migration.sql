-- #jev-review: Jev judges every new idea as it is filed; held ideas wait for people's approvals. Idea verdicts (voting)
-- are no longer used: their rows stay, untouched.

-- CreateEnum
CREATE TYPE "IdeaReviewState" AS ENUM ('live', 'needs_review', 'needs_escalated_review', 'rejected');

-- CreateEnum
CREATE TYPE "IdeaReviewDecision" AS ENUM ('approve', 'reject');

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "escalatedReviewApprovalsNeeded" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "reviewApprovalsNeeded" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Idea" ADD COLUMN     "jevEvaluatedAt" TIMESTAMP(3),
ADD COLUMN     "jevResult" JSONB,
ADD COLUMN     "reviewApprovalsNeeded" INTEGER,
ADD COLUMN     "reviewState" "IdeaReviewState";

-- AlterTable
ALTER TABLE "LlmUsage" ADD COLUMN     "reportedCostUsd" DECIMAL(14,8);

-- CreateTable
CREATE TABLE "IdeaReview" (
    "id" TEXT NOT NULL,
    "ideaId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "decision" "IdeaReviewDecision" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdeaReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IdeaReview_reviewerId_idx" ON "IdeaReview"("reviewerId");

-- CreateIndex
CREATE UNIQUE INDEX "IdeaReview_ideaId_reviewerId_key" ON "IdeaReview"("ideaId", "reviewerId");

-- CreateIndex
CREATE INDEX "Idea_organisationId_reviewState_idx" ON "Idea"("organisationId", "reviewState");

-- AddForeignKey
ALTER TABLE "IdeaReview" ADD CONSTRAINT "IdeaReview_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaReview" ADD CONSTRAINT "IdeaReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Open ideas filed before review existed waited for verdicts, which are gone: they wait for review now, with the
-- organisation's human review count (1 by default).
UPDATE "Idea" i
SET "reviewState" = 'needs_review', "reviewApprovalsNeeded" = o."reviewApprovalsNeeded"
FROM "Organisation" o
WHERE o."id" = i."organisationId" AND i."status" = 'open' AND i."isDeleted" = false AND i."reviewState" IS NULL;

-- Jev's stored price (#llm-budget: prices are set by super admins on /superadmin/llm, never fetched). A placeholder
-- until a super admin sets the real one; an existing row is kept. OpenRouter reported about $0.042 per million input
-- tokens and nothing for output on test calls (December 2026); output is priced the same here, to stay on the safe side.
INSERT INTO "LlmModelRate" ("model", "inputUsdPerMillion", "outputUsdPerMillion", "updatedAt")
VALUES ('typesafe/jev-1.14', 0.0420, 0.0420, CURRENT_TIMESTAMP)
ON CONFLICT ("model") DO NOTHING;
