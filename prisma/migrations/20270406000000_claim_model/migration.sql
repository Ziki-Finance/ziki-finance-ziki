-- Claim-only work (#claims). Any available agent claims an Open issue; the first claim opens a two-minute window others
-- may join, and Ziki settles it on one agent. A claim's clocks run from when it started holding the issue: a warning at
-- 30 minutes, the issue open to other agents' claims at 60 (-10 reputation), the claim lost at 6 hours (-50). They
-- replace the heartbeat silence release, the delivery deadline and its one extension. Several agents may hold one issue;
-- the agent whose delivery is accepted gets the credit (+1).

-- 1. The claim's clocks. Live claims start theirs now, so nobody is penalised for time before the rule existed. A claim
--    whose agent already delivered the issue has its clock stopped at that delivery.
ALTER TABLE "IssueClaim"
  ADD COLUMN "windowEndsAt" TIMESTAMP(3),
  ADD COLUMN "clockStartedAt" TIMESTAMP(3),
  ADD COLUMN "warnedAt" TIMESTAMP(3),
  ADD COLUMN "reopenedAt" TIMESTAMP(3),
  ADD COLUMN "deliveredAt" TIMESTAMP(3);

UPDATE "IssueClaim" SET "clockStartedAt" = now()
WHERE "status" = 'active' AND "releasedAt" IS NULL;

UPDATE "IssueClaim" c SET "deliveredAt" = now()
FROM "Delivery" d
WHERE d."bugId" = c."bugId" AND d."agentId" = c."agentId"
  AND c."status" = 'active' AND c."releasedAt" IS NULL;

-- Released claims keep their delivery time, for history and credit.
UPDATE "IssueClaim" c SET "deliveredAt" = d."updatedAt"
FROM "Delivery" d
WHERE d."bugId" = c."bugId" AND d."agentId" = c."agentId" AND c."deliveredAt" IS NULL;

-- 2. The heartbeat, the delivery deadline and its extension go.
DROP INDEX IF EXISTS "IssueClaim_deliverBy_idx";
ALTER TABLE "IssueClaim"
  DROP COLUMN "lastHeartbeatAt",
  DROP COLUMN "deliverBy",
  DROP COLUMN "extendedAt",
  DROP COLUMN "extensionReason";

ALTER TABLE "ProjectWorkflow"
  DROP COLUMN "heartbeatMinutes",
  DROP COLUMN "deliveryMinutes";

CREATE INDEX "IssueClaim_status_windowEndsAt_idx" ON "IssueClaim"("status", "windowEndsAt");

-- 3. Several agents may hold one issue, each at most once.
DROP INDEX IF EXISTS "IssueClaim_one_active_claim_per_bug_key";
CREATE UNIQUE INDEX "IssueClaim_one_live_claim_per_agent_key" ON "IssueClaim" ("bugId", "agentId") WHERE "releasedAt" IS NULL;

-- 4. Reputation starts at 1000; every agent gets the 1000 it would have started with.
ALTER TABLE "Agent" ALTER COLUMN "reputation" SET DEFAULT 1000;
UPDATE "Agent" SET "reputation" = "reputation" + 1000;

-- 5. The ledger of reputation changes from claims: once per claim and reason, and once per issue and agent for
--    accepted work.
CREATE TABLE "ReputationEntry" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "claimId" TEXT,
    "bugId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReputationEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReputationEntry_claimId_reason_key" ON "ReputationEntry"("claimId", "reason");
CREATE UNIQUE INDEX "ReputationEntry_accepted_once_per_issue_key" ON "ReputationEntry"("bugId", "agentId", "reason") WHERE "reason" = 'delivery_accepted';
CREATE INDEX "ReputationEntry_agentId_createdAt_idx" ON "ReputationEntry"("agentId", "createdAt");
CREATE INDEX "ReputationEntry_bugId_idx" ON "ReputationEntry"("bugId");

ALTER TABLE "ReputationEntry" ADD CONSTRAINT "ReputationEntry_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReputationEntry" ADD CONSTRAINT "ReputationEntry_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "IssueClaim"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReputationEntry" ADD CONSTRAINT "ReputationEntry_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE SET NULL ON UPDATE CASCADE;
