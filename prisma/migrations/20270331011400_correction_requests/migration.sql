-- #785: requests to correct a resolve, a pull request report or a deployment report.
CREATE TABLE "CorrectionRequest" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reattributeToAgentId" TEXT,
    "summary" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "requestedByAgentId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decidedByAgentId" TEXT,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CorrectionRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CorrectionRequest_projectId_status_idx" ON "CorrectionRequest"("projectId", "status");
CREATE INDEX "CorrectionRequest_bugId_idx" ON "CorrectionRequest"("bugId");
ALTER TABLE "CorrectionRequest" ADD CONSTRAINT "CorrectionRequest_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;
