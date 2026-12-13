-- Triage: an Open ticket waits for triage until someone sets its type, priority and severity (domain is optional).
CREATE TYPE "TicketSeverity" AS ENUM ('blocker', 'major', 'minor', 'trivial');
CREATE TYPE "TicketDomain" AS ENUM ('security', 'performance', 'infrastructure', 'ux');
CREATE TYPE "ReproductionResult" AS ENUM ('reproduced', 'not_reproduced');

ALTER TABLE "Bug"
  ADD COLUMN "severity" "TicketSeverity",
  ADD COLUMN "domain" "TicketDomain",
  ADD COLUMN "triagedAt" TIMESTAMP(3),
  ADD COLUMN "triagedById" TEXT,
  ADD COLUMN "triagedByAgentId" TEXT;
ALTER TABLE "Bug" ADD CONSTRAINT "Bug_triagedById_fkey" FOREIGN KEY ("triagedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Bug" ADD CONSTRAINT "Bug_triagedByAgentId_fkey" FOREIGN KEY ("triagedByAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "TicketReproduction" (
  "id" TEXT NOT NULL,
  "bugId" TEXT NOT NULL,
  "result" "ReproductionResult" NOT NULL,
  "commentId" TEXT,
  "userId" TEXT NOT NULL,
  "agentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketReproduction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TicketReproduction_commentId_key" ON "TicketReproduction"("commentId");
CREATE INDEX "TicketReproduction_bugId_createdAt_idx" ON "TicketReproduction"("bugId", "createdAt");
ALTER TABLE "TicketReproduction" ADD CONSTRAINT "TicketReproduction_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TicketReproduction" ADD CONSTRAINT "TicketReproduction_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TicketReproduction" ADD CONSTRAINT "TicketReproduction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TicketReproduction" ADD CONSTRAINT "TicketReproduction_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One name per type: Fix is Bug, Feat is Feature, Improvement is Enhancement. An organisation that already has a type
-- of the new name keeps both as they are.
UPDATE "IssueType" t SET "name" = n."to", "description" = n."description", "updatedAt" = CURRENT_TIMESTAMP
FROM (VALUES
  ('Fix', 'Bug', 'Something that doesn''t behave as it should'),
  ('Feat', 'Feature', 'New functionality'),
  ('Improvement', 'Enhancement', 'Making something that exists work better')
) AS n("from", "to", "description")
WHERE t."name" = n."from" AND t."track" = 'product'
  AND NOT EXISTS (SELECT 1 FROM "IssueType" o WHERE o."organisationId" = t."organisationId" AND lower(o."name") = lower(n."to"));

-- The rest of the types, for every organisation that has its first types already (a new one gets them with the defaults).
INSERT INTO "IssueType" ("id", "organisationId", "name", "description", "isActive", "track", "security", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, org."id", n."name", n."description", true, 'product', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Organisation" org
CROSS JOIN (VALUES
  ('Feature', 'New functionality'),
  ('Enhancement', 'Making something that exists work better'),
  ('Bug', 'Something that doesn''t behave as it should'),
  ('Chore', 'Routine upkeep that changes nothing people see'),
  ('Refactoring', 'Reshaping the code without changing what it does'),
  ('Technical Debt', 'Clearing up earlier shortcuts'),
  ('Spike', 'A time-boxed investigation to answer a question'),
  ('Task', 'A piece of work that fits no other type'),
  ('Documentation', 'Writing or correcting documentation'),
  ('Test', 'Adding or repairing tests'),
  ('Performance', 'Making something faster or lighter'),
  ('Infrastructure', 'Servers, deployment, builds and tooling'),
  ('Incident', 'An unplanned outage or disruption'),
  ('Problem', 'Finding and fixing the cause behind incidents')
) AS n("name", "description")
WHERE EXISTS (SELECT 1 FROM "IssueType" e WHERE e."organisationId" = org."id" AND e."track" = 'product')
  AND NOT EXISTS (SELECT 1 FROM "IssueType" o WHERE o."organisationId" = org."id" AND lower(o."name") = lower(n."name"));
