-- #one-ticket (docs/ideas-into-issues.md), release 2 of 2: drop what release 1 kept as the backup.
--
-- Release 1 copied every idea into "Bug" and pointed everything that hung off one at its ticket, keeping "Idea",
-- "IdeaVerdict", "IdeaReview", "LegacyPublicSubmission", "IssueConfirmation", "ConfirmationPenalty", every "ideaId"
-- column, "Bug"."demotedToIdeaId", the confirmation reply columns and the confirmation counts unused, and left
-- Requires confirmation in the substatus type. None of them is in schema.prisma, so no code reads them.
--
-- One statement, so it applies whole or not at all, and a failed run is safe to retry. It first checks the copy once
-- more against this database: an idea with no ticket, or a child row still only on its idea, keeps everything and
-- only warns, so a deploy never loses data and never fails on the check. Its locks are taken with a timeout, so it
-- never queues behind the live app for long; if it times out the deploy stops with the old container serving.
DO $$
DECLARE
  problem TEXT := NULL;
  missing BIGINT;
  child TEXT;
BEGIN
  PERFORM set_config('lock_timeout', '15s', true);

  IF to_regclass('public."Idea"') IS NULL THEN
    RETURN; -- dropped already
  END IF;

  -- 1. Every idea that never became an issue is a ticket with the same id.
  SELECT count(*) INTO missing FROM "Idea" i
  WHERE i."issueId" IS NULL AND NOT EXISTS (SELECT 1 FROM "Bug" b WHERE b."id" = i."id");
  IF missing > 0 THEN problem := missing || ' ideas have no ticket'; END IF;

  -- 2. No child row is still only on its idea, where that idea has a ticket to be on.
  IF problem IS NULL THEN
    FOREACH child IN ARRAY ARRAY['Comment', 'Attachment', 'PointEntry', 'IdempotencyKey', 'SecretAlert', 'LlmUsage',
                                 'IntakeQuestion', 'SecurityFinding', 'PriorityVote', 'HumanApproval'] LOOP
      EXECUTE format(
        'SELECT count(*) FROM %I c JOIN "Idea" i ON i."id" = c."ideaId"
         WHERE c."bugId" IS NULL AND EXISTS (SELECT 1 FROM "Bug" b WHERE b."id" = coalesce(i."issueId", i."id"))', child)
      INTO missing;
      IF missing > 0 THEN problem := missing || ' ' || child || ' rows are still only on their idea'; EXIT; END IF;
    END LOOP;
  END IF;

  IF problem IS NOT NULL THEN
    RAISE WARNING '[one-ticket] Not dropping the idea tables: %. Nothing was changed.', problem;
    RETURN;
  END IF;

  -- 3. A comment needed a ticket or an idea; the idea half goes with its column. Nothing is deleted: a comment left
  -- only on an idea whose issue was deleted keeps its row, as release 1 kept it.
  ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_bugId_or_ideaId_check";

  -- 4. The idea columns, then the tables (their triggers go with them), then the types only they used.
  FOREACH child IN ARRAY ARRAY['Comment', 'Attachment', 'PointEntry', 'IdempotencyKey', 'SecretAlert', 'LlmUsage',
                               'IntakeQuestion', 'SecurityFinding', 'PriorityVote', 'HumanApproval'] LOOP
    EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS "ideaId" CASCADE', child);
  END LOOP;
  ALTER TABLE "Bug" DROP COLUMN IF EXISTS "demotedToIdeaId" CASCADE;
  -- Replies to a confirmation, and the confirmation counts: confirmations went in release 1.
  ALTER TABLE "Comment" DROP COLUMN IF EXISTS "confirmationId" CASCADE;
  ALTER TABLE "Attachment" DROP COLUMN IF EXISTS "confirmationId" CASCADE;
  ALTER TABLE "Organisation" DROP COLUMN IF EXISTS "defaultConfirmationsNeeded";
  ALTER TABLE "ProjectWorkflow" DROP COLUMN IF EXISTS "confirmationsNeeded";

  DROP TABLE IF EXISTS "IdeaVerdict", "IdeaReview", "LegacyPublicSubmission", "IssueConfirmation", "ConfirmationPenalty" CASCADE;
  DROP TABLE IF EXISTS "Idea" CASCADE;
  -- Only the Idea table's trigger used it, and that went with the table.
  DROP FUNCTION IF EXISTS "Idea_delete_own_comments"();

  DROP TYPE IF EXISTS "IdeaOpinion", "IdeaStatus", "IdeaReviewState", "ConfirmationVerdict";

  -- 5. Requires confirmation leaves the substatus list (Postgres can't drop one value, so the type is rebuilt). Release
  -- 1 opened every ticket in it; any reopen history that still names it says Open, as those tickets did.
  IF EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t."oid" = e."enumtypid"
             WHERE t."typname" = 'Substatus' AND e."enumlabel" = 'requires_confirmation') THEN
    UPDATE "Bug" SET "substatus" = 'open' WHERE "substatus" = 'requires_confirmation';
    UPDATE "IssueReopen" SET "fromSubstatus" = 'open' WHERE "fromSubstatus" = 'requires_confirmation';
    UPDATE "IssueReopen" SET "toSubstatus" = 'open' WHERE "toSubstatus" = 'requires_confirmation';
    CREATE TYPE "Substatus_new" AS ENUM ('feedback', 'needs_review', 'needs_escalated_review', 'open', 'in_progress',
      'requires_review', 'accepted', 'ready_to_merge', 'error', 'awaiting_release', 'on_dev', 'on_staging', 'on_prod',
      'published', 'force_merged', 'merged_broken', 'closed');
    ALTER TABLE "Bug" ALTER COLUMN "substatus" DROP DEFAULT;
    ALTER TABLE "Bug" ALTER COLUMN "substatus" TYPE "Substatus_new" USING ("substatus"::text::"Substatus_new");
    ALTER TABLE "IssueReopen" ALTER COLUMN "fromSubstatus" TYPE "Substatus_new" USING ("fromSubstatus"::text::"Substatus_new");
    ALTER TABLE "IssueReopen" ALTER COLUMN "toSubstatus" TYPE "Substatus_new" USING ("toSubstatus"::text::"Substatus_new");
    ALTER TYPE "Substatus" RENAME TO "Substatus_old";
    ALTER TYPE "Substatus_new" RENAME TO "Substatus";
    DROP TYPE "Substatus_old";
    ALTER TABLE "Bug" ALTER COLUMN "substatus" SET DEFAULT 'open';
  END IF;
END $$;
