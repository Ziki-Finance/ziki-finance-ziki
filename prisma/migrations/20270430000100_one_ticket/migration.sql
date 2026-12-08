-- #one-ticket (docs/ideas-into-issues.md): ideas become issues, and Requires confirmation goes away.
--
-- Release 1 of 2. Every idea that never became an issue is copied into "Bug" with the same id and number (ideas and
-- issues already share one number sequence per organisation, #one-number), and everything that hung off it is pointed
-- at its ticket. A converted idea's number becomes an alias of its issue. Nothing is deleted or dropped: "Idea",
-- "IdeaVerdict", "IdeaReview", "LegacyPublicSubmission", "IssueConfirmation", "ConfirmationPenalty" and every "ideaId"
-- column stay as they were, unused, as the backup. Release 2 drops them.

-- 1. What only ideas had, on the ticket.
ALTER TABLE "Bug" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'internal';
ALTER TABLE "Bug" ADD COLUMN "publicTrackingTokenHash" TEXT;
ALTER TABLE "Bug" ADD COLUMN "rationale" TEXT;
ALTER TABLE "Bug" ADD COLUMN "intakeState" TEXT;
ALTER TABLE "Bug" ADD COLUMN "intakeAskedAt" TIMESTAMP(3);
ALTER TABLE "Bug" ADD COLUMN "intakeRemindedAt" TIMESTAMP(3);
ALTER TABLE "Bug" ADD COLUMN "intakeSummary" TEXT;
ALTER TABLE "Bug" ADD COLUMN "reviewApprovalsNeeded" INTEGER;
ALTER TABLE "Bug" ADD COLUMN "jevResult" JSONB;
ALTER TABLE "Bug" ADD COLUMN "jevEvaluatedAt" TIMESTAMP(3);
ALTER TABLE "Bug" ADD COLUMN "legacyComments" JSONB;
-- A ticket an issue was folded back into before tickets were one (an issue demoted to an idea, #801).
ALTER TABLE "Bug" ADD COLUMN "replacedById" TEXT;
CREATE UNIQUE INDEX "Bug_publicTrackingTokenHash_key" ON "Bug"("publicTrackingTokenHash");
CREATE INDEX "Bug_organisationId_status_idx" ON "Bug"("organisationId", "status");
ALTER TABLE "Bug" ADD CONSTRAINT "Bug_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "Bug"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. Child tables that only pointed at ideas get a ticket column.
ALTER TABLE "IntakeQuestion" ADD COLUMN "bugId" TEXT;
ALTER TABLE "LlmUsage" ADD COLUMN "bugId" TEXT;
CREATE INDEX "LlmUsage_bugId_idx" ON "LlmUsage"("bugId");

-- A reviewer's decision on a ticket held for review (#jev-review), as "IdeaReview" was on an idea.
CREATE TABLE "IssueReview" (
  "id" TEXT NOT NULL,
  "bugId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "decision" "IdeaReviewDecision" NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IssueReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IssueReview_bugId_reviewerId_key" ON "IssueReview"("bugId", "reviewerId");
CREATE INDEX "IssueReview_reviewerId_idx" ON "IssueReview"("reviewerId");
ALTER TABLE "IssueReview" ADD CONSTRAINT "IssueReview_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IssueReview" ADD CONSTRAINT "IssueReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A public report's owner, now on the ticket. The idea-keyed table is kept, renamed, as the backup.
ALTER TABLE "PublicSubmission" RENAME TO "LegacyPublicSubmission";
ALTER TABLE "LegacyPublicSubmission" RENAME CONSTRAINT "PublicSubmission_pkey" TO "LegacyPublicSubmission_pkey";
ALTER TABLE "LegacyPublicSubmission" RENAME CONSTRAINT "PublicSubmission_ideaId_fkey" TO "LegacyPublicSubmission_ideaId_fkey";
ALTER TABLE "LegacyPublicSubmission" RENAME CONSTRAINT "PublicSubmission_userId_fkey" TO "LegacyPublicSubmission_userId_fkey";
ALTER INDEX "PublicSubmission_userId_idx" RENAME TO "LegacyPublicSubmission_userId_idx";
CREATE TABLE "PublicSubmission" (
  "bugId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PublicSubmission_pkey" PRIMARY KEY ("bugId")
);
CREATE INDEX "PublicSubmission_userId_idx" ON "PublicSubmission"("userId");
ALTER TABLE "PublicSubmission" ADD CONSTRAINT "PublicSubmission_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PublicSubmission" ADD CONSTRAINT "PublicSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- An old number that now names another ticket: a converted idea's number names the issue it became.
CREATE TABLE "IssueNumberAlias" (
  "organisationId" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "bugId" TEXT NOT NULL,
  CONSTRAINT "IssueNumberAlias_pkey" PRIMARY KEY ("organisationId", "number")
);
CREATE INDEX "IssueNumberAlias_bugId_idx" ON "IssueNumberAlias"("bugId");
ALTER TABLE "IssueNumberAlias" ADD CONSTRAINT "IssueNumberAlias_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IssueNumberAlias" ADD CONSTRAINT "IssueNumberAlias_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. Which ticket each idea is now: its issue when it was converted, else itself (copied below, same id).
CREATE TEMPORARY TABLE "_ticket_of" ("ideaId" TEXT PRIMARY KEY, "bugId" TEXT NOT NULL, "copied" BOOLEAN NOT NULL) ON COMMIT DROP;
INSERT INTO "_ticket_of" ("ideaId", "bugId", "copied")
SELECT i."id",
       CASE WHEN i."status" = 'converted' AND i."issueId" IS NOT NULL THEN i."issueId" ELSE i."id" END,
       NOT (i."status" = 'converted' AND i."issueId" IS NOT NULL)
FROM "Idea" i;

-- 4. Copy the ideas that never became an issue. Same id, same number: the numbering trigger is off for the copy.
ALTER TABLE "Bug" DISABLE TRIGGER "Bug_assign_organisation_number";
INSERT INTO "Bug" (
  "id", "number", "title", "summary", "description", "status", "substatus",
  "typeId", "assetId", "isDeleted", "deletedAt", "proofLinks",
  "reporterId", "beneficiaryUserId", "createdByAgentId", "organisationId", "projectId", "track",
  "priority", "priorityVoteCount",
  "closeReason", "closeEvidence", "closedAt",
  "humanApprovalKind", "humanApprovalReason",
  "source", "publicTrackingTokenHash", "rationale",
  "intakeState", "intakeAskedAt", "intakeRemindedAt", "intakeSummary",
  "reviewApprovalsNeeded", "jevResult", "jevEvaluatedAt", "legacyComments",
  "createdAt", "updatedAt"
)
SELECT
  i."id", i."number", i."title", i."summary", i."description",
  CASE WHEN i."status" = 'open' THEN 'feedback' ELSE 'closed' END::"Status",
  CASE
    WHEN i."status" <> 'open' THEN 'closed'
    WHEN i."reviewState" = 'needs_escalated_review' THEN 'needs_escalated_review'
    WHEN i."source" = 'public' AND i."reviewState" IS NULL THEN 'feedback'
    ELSE 'needs_review'
  END::"Substatus",
  i."typeId", i."assetId",
  -- A converted idea whose issue is gone has nothing to come back to: kept, deleted.
  i."isDeleted" OR i."status" = 'converted', COALESCE(i."deletedAt", CASE WHEN i."status" = 'converted' THEN i."updatedAt" END),
  i."proofLinks",
  i."reporterId", i."beneficiaryUserId", i."createdByAgentId", i."organisationId", i."projectId", i."track",
  i."priority", i."priorityVoteCount",
  CASE
    WHEN i."status" = 'rejected' THEN 'rejected'
    WHEN i."status" = 'archived' THEN CASE i."archiveReason"
      WHEN 'already_implemented' THEN 'already_implemented'
      WHEN 'duplicate' THEN 'duplicate'
      WHEN 'wrong_project' THEN 'wrong_project'
      WHEN 'withdrawn' THEN 'withdrawn'
      ELSE 'invalid'
    END
    WHEN i."status" = 'converted' THEN 'withdrawn'
  END,
  CASE WHEN i."status" = 'rejected' THEN i."rejectReason" WHEN i."status" = 'archived' THEN i."archiveEvidence" END,
  CASE WHEN i."status" = 'rejected' THEN COALESCE(i."rejectedAt", i."updatedAt") WHEN i."status" = 'archived' THEN COALESCE(i."archivedAt", i."updatedAt") WHEN i."status" = 'converted' THEN i."updatedAt" END,
  i."humanApprovalKind", i."humanApprovalReason",
  i."source", i."publicTrackingTokenHash", i."rationale",
  i."intakeState", i."intakeAskedAt", i."intakeRemindedAt", i."intakeSummary",
  i."reviewApprovalsNeeded", i."jevResult", i."jevEvaluatedAt", i."legacyComments",
  i."createdAt", i."updatedAt"
FROM "Idea" i
JOIN "_ticket_of" t ON t."ideaId" = i."id" AND t."copied";
ALTER TABLE "Bug" ENABLE TRIGGER "Bug_assign_organisation_number";

-- Each copied ticket's history starts with its filing, as an issue's does.
INSERT INTO "BugActivity" ("id", "bugId", "actorId", "type", "summary", "metadata", "createdAt")
SELECT 'one-ticket-' || i."id", i."id", i."reporterId", 'created', 'created this issue (“' || left(i."title", 80) || '”)', jsonb_build_object('fromIdea', i."number"), i."createdAt"
FROM "Idea" i JOIN "_ticket_of" t ON t."ideaId" = i."id" AND t."copied";

-- An archived duplicate points at what it duplicates: "issue:34" by number, "idea:12" through the idea's ticket.
UPDATE "Bug" b SET "duplicateOfId" = target."id"
FROM "Idea" i
JOIN "Bug" target ON target."organisationId" = i."organisationId" AND target."number" = CAST(split_part(i."archiveDuplicateOf", ':', 2) AS INTEGER)
WHERE b."id" = i."id" AND i."status" = 'archived' AND i."archiveDuplicateOf" ~ '^issue:[0-9]+$' AND target."id" <> b."id";
UPDATE "Bug" b SET "duplicateOfId" = t."bugId"
FROM "Idea" i
JOIN "Idea" other ON other."organisationId" = i."organisationId" AND other."number" = CAST(split_part(i."archiveDuplicateOf", ':', 2) AS INTEGER)
JOIN "_ticket_of" t ON t."ideaId" = other."id"
WHERE b."id" = i."id" AND i."status" = 'archived' AND i."archiveDuplicateOf" ~ '^idea:[0-9]+$' AND t."bugId" <> b."id";

-- 5. Old numbers that now name another ticket: a converted idea's number, and an idea's number from before ideas had
-- their own table. A number some ticket already has is never an alias.
INSERT INTO "IssueNumberAlias" ("organisationId", "number", "bugId")
SELECT DISTINCT ON (i."organisationId", n."number") i."organisationId", n."number", t."bugId"
FROM "Idea" i
JOIN "_ticket_of" t ON t."ideaId" = i."id"
CROSS JOIN LATERAL (SELECT i."number" AS "number" WHERE NOT t."copied" UNION ALL SELECT i."legacyBugNumber" WHERE i."legacyBugNumber" IS NOT NULL) n
WHERE NOT EXISTS (SELECT 1 FROM "Bug" b WHERE b."organisationId" = i."organisationId" AND b."number" = n."number")
ORDER BY i."organisationId", n."number", i."createdAt";

-- An issue once folded back into an idea (#801) points at that idea's ticket.
UPDATE "Bug" b SET "replacedById" = t."bugId"
FROM "_ticket_of" t
WHERE b."demotedToIdeaId" = t."ideaId" AND t."bugId" <> b."id";

-- 6. Everything that hung off an idea, onto its ticket.
UPDATE "Comment" c SET "bugId" = t."bugId" FROM "_ticket_of" t WHERE c."ideaId" = t."ideaId" AND c."bugId" IS NULL;
UPDATE "Attachment" a SET "bugId" = t."bugId" FROM "_ticket_of" t WHERE a."ideaId" = t."ideaId" AND a."bugId" IS NULL;
UPDATE "PointEntry" p SET "bugId" = t."bugId" FROM "_ticket_of" t WHERE p."ideaId" = t."ideaId" AND p."bugId" IS NULL;
UPDATE "IdempotencyKey" k SET "bugId" = t."bugId" FROM "_ticket_of" t WHERE k."ideaId" = t."ideaId" AND k."bugId" IS NULL;
UPDATE "SecretAlert" s SET "bugId" = t."bugId" FROM "_ticket_of" t WHERE s."ideaId" = t."ideaId" AND s."bugId" IS NULL;
UPDATE "LlmUsage" u SET "bugId" = t."bugId" FROM "_ticket_of" t WHERE u."ideaId" = t."ideaId";
UPDATE "IntakeQuestion" q SET "bugId" = t."bugId" FROM "_ticket_of" t WHERE q."ideaId" = t."ideaId";
-- One per ticket (or per voter, per person): a row that would clash with one the ticket already has stays on the idea.
UPDATE "SecurityFinding" f SET "bugId" = t."bugId" FROM "_ticket_of" t
WHERE f."ideaId" = t."ideaId" AND f."bugId" IS NULL AND NOT EXISTS (SELECT 1 FROM "SecurityFinding" g WHERE g."bugId" = t."bugId");
UPDATE "PriorityVote" v SET "bugId" = t."bugId" FROM "_ticket_of" t
WHERE v."ideaId" = t."ideaId" AND v."bugId" IS NULL AND NOT EXISTS (SELECT 1 FROM "PriorityVote" w WHERE w."bugId" = t."bugId" AND w."voterKey" = v."voterKey");
UPDATE "HumanApproval" h SET "bugId" = t."bugId" FROM "_ticket_of" t
WHERE h."ideaId" = t."ideaId" AND h."bugId" IS NULL AND NOT EXISTS (SELECT 1 FROM "HumanApproval" g WHERE g."bugId" = t."bugId" AND g."userId" = h."userId");
INSERT INTO "IssueReview" ("id", "bugId", "reviewerId", "decision", "note", "createdAt")
SELECT r."id", t."bugId", r."reviewerId", r."decision", r."note", r."createdAt"
FROM "IdeaReview" r JOIN "_ticket_of" t ON t."ideaId" = r."ideaId"
ON CONFLICT DO NOTHING;
INSERT INTO "PublicSubmission" ("bugId", "userId", "createdAt")
SELECT t."bugId", s."userId", s."createdAt"
FROM "LegacyPublicSubmission" s JOIN "_ticket_of" t ON t."ideaId" = s."ideaId"
ON CONFLICT DO NOTHING;

-- Questions now hang off tickets; an idea's backup rows keep their ideaId.
ALTER TABLE "IntakeQuestion" ALTER COLUMN "ideaId" DROP NOT NULL;
DELETE FROM "IntakeQuestion" WHERE "bugId" IS NULL;
ALTER TABLE "IntakeQuestion" ALTER COLUMN "bugId" SET NOT NULL;
CREATE UNIQUE INDEX "IntakeQuestion_bugId_position_key" ON "IntakeQuestion"("bugId", "position");
ALTER TABLE "IntakeQuestion" ADD CONSTRAINT "IntakeQuestion_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 7. No confirmation gate: an issue waiting for confirmations is Open, claimable at once.
INSERT INTO "BugActivity" ("id", "bugId", "actorId", "type", "summary", "metadata", "createdAt")
SELECT 'one-ticket-open-' || b."id", b."id", b."reporterId", 'status_changed', 'Moved from Requires confirmation to Open: tickets no longer wait for confirmations',
       jsonb_build_object('field', 'status', 'from', 'requires_confirmation', 'to', 'open', 'via', 'one_ticket'), CURRENT_TIMESTAMP
FROM "Bug" b WHERE b."substatus" = 'requires_confirmation';
UPDATE "Bug" SET "substatus" = 'open', "status" = 'open' WHERE "substatus" = 'requires_confirmation';
ALTER TABLE "Bug" ALTER COLUMN "substatus" SET DEFAULT 'open';

-- 8. Search: the ideas' own documents go; the tickets were queued as they were copied.
INSERT INTO "SearchIndexOutbox" ("kind", "sourceId", "action", "organisationId", "projectId")
SELECT 'idea', i."id", 'delete', i."organisationId", i."projectId" FROM "Idea" i;
