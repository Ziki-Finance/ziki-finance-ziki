-- #1713: a plan is one plan with a timeline of versions that are never changed; discarding takes the whole plan.
-- Until now each revision was its own plan row. A ticket's active rows become one plan (the oldest row), their texts its
-- versions 1..n, oldest first; a discarded row stays a discarded plan with one version. Approvals of the newest active
-- row carry over, for its version; suggestions move to the plan; designs move to their version.

CREATE TABLE "TicketPlanVersion" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "agentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketPlanVersion_pkey" PRIMARY KEY ("id")
);

CREATE TEMP TABLE plan_map ON COMMIT DROP AS
SELECT p."id" AS old_id,
       CASE WHEN p."discardedAt" IS NULL
            THEN first_value(p."id") OVER (PARTITION BY p."bugId", p."discardedAt" IS NULL ORDER BY p."createdAt", p."id")
            ELSE p."id" END AS plan_id,
       CASE WHEN p."discardedAt" IS NULL
            THEN row_number() OVER (PARTITION BY p."bugId", p."discardedAt" IS NULL ORDER BY p."createdAt", p."id")
            ELSE 1 END AS number,
       CASE WHEN p."discardedAt" IS NULL
            THEN row_number() OVER (PARTITION BY p."bugId", p."discardedAt" IS NULL ORDER BY p."createdAt" DESC, p."id" DESC) = 1
            ELSE TRUE END AS newest
FROM "TicketPlan" p;

INSERT INTO "TicketPlanVersion" ("id", "planId", "number", "body", "authorId", "createdAt")
SELECT 'v' || m.old_id, m.plan_id, m.number, p."body", p."authorId", p."createdAt"
FROM plan_map m JOIN "TicketPlan" p ON p."id" = m.old_id;

-- Designs belong to the version made from their row.
ALTER TABLE "TicketPlanDesign" DROP CONSTRAINT "TicketPlanDesign_planId_fkey";
DROP INDEX "TicketPlanDesign_planId_attachmentId_key";
ALTER TABLE "TicketPlanDesign" ADD COLUMN "versionId" TEXT;
UPDATE "TicketPlanDesign" SET "versionId" = 'v' || "planId";
ALTER TABLE "TicketPlanDesign" DROP COLUMN "planId";
ALTER TABLE "TicketPlanDesign" ALTER COLUMN "versionId" SET NOT NULL;

-- Approvals count for the version they approved: only those of a row's current text, on its newest row, carry over.
DELETE FROM "TicketPlanApproval" a USING plan_map m, "TicketPlan" p
WHERE a."planId" = m.old_id AND p."id" = m.old_id AND (NOT m.newest OR a."version" <> p."version");
UPDATE "TicketPlanApproval" a SET "planId" = m.plan_id, "version" = m.number FROM plan_map m WHERE a."planId" = m.old_id;

UPDATE "TicketPlanSuggestion" s SET "planId" = m.plan_id FROM plan_map m WHERE s."planId" = m.old_id AND m.plan_id <> m.old_id;

-- The merged rows are now versions of their plan.
UPDATE "TicketPlan" p SET "updatedAt" = v.latest
FROM (SELECT "planId", max("createdAt") AS latest FROM "TicketPlanVersion" GROUP BY "planId") v WHERE v."planId" = p."id";
DELETE FROM "TicketPlan" p USING plan_map m WHERE p."id" = m.old_id AND m.plan_id <> m.old_id;

ALTER TABLE "TicketPlan" DROP COLUMN "body", DROP COLUMN "version";

CREATE UNIQUE INDEX "TicketPlanVersion_planId_number_key" ON "TicketPlanVersion"("planId", "number");
CREATE UNIQUE INDEX "TicketPlanDesign_versionId_attachmentId_key" ON "TicketPlanDesign"("versionId", "attachmentId");
ALTER TABLE "TicketPlanVersion" ADD CONSTRAINT "TicketPlanVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TicketPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TicketPlanVersion" ADD CONSTRAINT "TicketPlanVersion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TicketPlanVersion" ADD CONSTRAINT "TicketPlanVersion_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TicketPlanDesign" ADD CONSTRAINT "TicketPlanDesign_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TicketPlanVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
