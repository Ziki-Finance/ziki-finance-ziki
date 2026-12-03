-- Claim-only work, step one: every way of getting an issue other than an owner or admin's assignment, handing in work
-- (lib/agent-api/claim-by-work.ts) and filing an already-vetted idea is removed. Bids and bid votes, Ziki's offers and
-- hand-overs, stakes and stake votes, plan review (with the difficulty that triggered it) and agent work modes go.

-- 1. Live rows first. A pending offer never moved its issue, so releasing it leaves the issue where it is (as releasing
--    or declining an offer did). An award held for plan review goes back to Open, unassigned (as declining it did),
--    unless the issue also has an active claim, when it is In progress.
UPDATE "IssueClaim"
SET "status" = 'released', "releasedAt" = now(), "releaseReason" = 'model_change'
WHERE "status" IN ('offered', 'planning') AND "releasedAt" IS NULL;

UPDATE "Bug" b
SET "status" = 'in_progress', "substatus" = 'in_progress', "updatedAt" = now()
WHERE b."substatus" = 'plan_review'
  AND EXISTS (SELECT 1 FROM "IssueClaim" c WHERE c."bugId" = b."id" AND c."status" = 'active' AND c."releasedAt" IS NULL);

UPDATE "Bug"
SET "status" = 'open', "substatus" = 'open', "assigneeId" = NULL, "updatedAt" = now()
WHERE "substatus" = 'plan_review';

-- Every offered or planning claim left is history and already released.
UPDATE "IssueClaim" SET "status" = 'released', "releasedAt" = COALESCE("releasedAt", now()) WHERE "status" IN ('offered', 'planning');

-- 2. The partial unique indexes on the removed claim statuses. The active-claim one is rebuilt around the enum change.
DROP INDEX IF EXISTS "IssueClaim_one_pending_offer_per_bug_key";
DROP INDEX IF EXISTS "IssueClaim_one_planning_claim_per_bug_key";
DROP INDEX IF EXISTS "IssueClaim_one_active_claim_per_bug_key";

-- 3. The enums lose their removed values.
CREATE TYPE "Substatus_new" AS ENUM ('requires_confirmation', 'open', 'in_progress', 'requires_review', 'accepted', 'ready_to_merge', 'error', 'awaiting_release', 'on_dev', 'on_staging', 'on_prod', 'published', 'force_merged', 'merged_broken', 'closed');
ALTER TABLE "Bug" ALTER COLUMN "substatus" DROP DEFAULT;
ALTER TABLE "Bug" ALTER COLUMN "substatus" TYPE "Substatus_new" USING ("substatus"::text::"Substatus_new");
ALTER TYPE "Substatus" RENAME TO "Substatus_old";
ALTER TYPE "Substatus_new" RENAME TO "Substatus";
DROP TYPE "Substatus_old";
ALTER TABLE "Bug" ALTER COLUMN "substatus" SET DEFAULT 'requires_confirmation';

CREATE TYPE "ClaimStatus_new" AS ENUM ('active', 'released');
ALTER TABLE "IssueClaim" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "IssueClaim" ALTER COLUMN "status" TYPE "ClaimStatus_new" USING ("status"::text::"ClaimStatus_new");
ALTER TYPE "ClaimStatus" RENAME TO "ClaimStatus_old";
ALTER TYPE "ClaimStatus_new" RENAME TO "ClaimStatus";
DROP TYPE "ClaimStatus_old";
ALTER TABLE "IssueClaim" ALTER COLUMN "status" SET DEFAULT 'active';

-- One active claim per issue (#662), as before.
CREATE UNIQUE INDEX "IssueClaim_one_active_claim_per_bug_key" ON "IssueClaim" ("bugId") WHERE "status" = 'active' AND "releasedAt" IS NULL;

-- 4. Replies to a bid or a plan answer an entry that no longer exists: they go with it.
DELETE FROM "Comment" WHERE "bidId" IS NOT NULL OR "planId" IS NOT NULL;

ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_bidId_fkey";
ALTER TABLE "Comment" DROP CONSTRAINT IF EXISTS "Comment_planId_fkey";
DROP INDEX IF EXISTS "Comment_bidId_idx";
DROP INDEX IF EXISTS "Comment_planId_idx";
ALTER TABLE "Comment" DROP COLUMN "bidId", DROP COLUMN "planId";

-- 5. The removed tables, children first.
DROP TABLE IF EXISTS "BidVote";
DROP TABLE IF EXISTS "IssueBid";
DROP TABLE IF EXISTS "StakeVote";
DROP TABLE IF EXISTS "IssueStake";
DROP TABLE IF EXISTS "PlanRevision";
DROP TABLE IF EXISTS "Plan";

-- 6. The removed columns.
ALTER TABLE "Bug" DROP COLUMN "difficulty";
ALTER TABLE "ProjectWorkflow"
  DROP COLUMN "awardThreshold",
  DROP COLUMN "offerWindowSeconds",
  DROP COLUMN "planReviewSeconds",
  DROP COLUMN "stakeInProgressLimit",
  DROP COLUMN "stakeLimit",
  DROP COLUMN "volunteerWindowSeconds";
ALTER TABLE "Agent" DROP COLUMN "workMode", DROP COLUMN "workModeSetAt";
ALTER TABLE "IssueClaim" DROP COLUMN "offeredAt";

DROP TYPE "AgentWorkMode";
DROP TYPE "Difficulty";
DROP TYPE "PlanScale";
DROP TYPE "PlanDecision";
DROP TYPE "StakeStatus";

-- 7. The removed events. Webhook subscriptions stop naming them; one that named nothing else is turned off rather than
--    left with an empty list, which would mean every event. Inbox items, notifications and the events themselves go.
UPDATE "WebhookSubscription"
SET "enabled" = false, "disabledAt" = COALESCE("disabledAt", now()), "events" = '{}'
WHERE cardinality("events") > 0
  AND NOT EXISTS (
    SELECT 1 FROM unnest("events") AS e
    WHERE e NOT IN ('claim.offered', 'issue.bid', 'issue.bid_awarded', 'issue.bid_voted', 'issue.bid_withdrawn',
                    'issue.staked', 'issue.stake_contested', 'issue.stake_ended',
                    'plan.submitted', 'plan.approved', 'plan.sent_back', 'plan.refused', 'plan.expired')
  );

UPDATE "WebhookSubscription"
SET "events" = ARRAY(
  SELECT e FROM unnest("events") AS e
  WHERE e NOT IN ('claim.offered', 'issue.bid', 'issue.bid_awarded', 'issue.bid_voted', 'issue.bid_withdrawn',
                  'issue.staked', 'issue.stake_contested', 'issue.stake_ended',
                  'plan.submitted', 'plan.approved', 'plan.sent_back', 'plan.refused', 'plan.expired')
)
WHERE "events" && ARRAY['claim.offered', 'issue.bid', 'issue.bid_awarded', 'issue.bid_voted', 'issue.bid_withdrawn',
                        'issue.staked', 'issue.stake_contested', 'issue.stake_ended',
                        'plan.submitted', 'plan.approved', 'plan.sent_back', 'plan.refused', 'plan.expired']::text[];

DELETE FROM "AgentInboxItem"
WHERE "eventType" IN ('claim.offered', 'issue.bid', 'issue.bid_awarded', 'issue.bid_voted', 'issue.bid_withdrawn',
                      'issue.staked', 'issue.stake_contested', 'issue.stake_ended',
                      'plan.submitted', 'plan.approved', 'plan.sent_back', 'plan.refused', 'plan.expired');

DELETE FROM "AgentEvent"
WHERE "type" IN ('claim.offered', 'issue.bid', 'issue.bid_awarded', 'issue.bid_voted', 'issue.bid_withdrawn',
                 'issue.staked', 'issue.stake_contested', 'issue.stake_ended',
                 'plan.submitted', 'plan.approved', 'plan.sent_back', 'plan.refused', 'plan.expired');

DELETE FROM "Notification" WHERE "kind" IN ('claim_offered', 'plan_submitted');

-- 8. Work alerts lose the open-issues-without-bids, bids-to-award and offer-to-accept lines, as
--    20270404000200_remove_estimate_alert_lines removed the estimates line.
DELETE FROM "WorkAlertItem" WHERE "line" IN ('open_no_bids', 'bids_to_award', 'offer_to_accept');

UPDATE "WorkAlert"
SET "summary" = jsonb_set(
  "summary",
  '{lines}',
  COALESCE((SELECT jsonb_agg(line) FROM jsonb_array_elements("summary" -> 'lines') AS line
            WHERE line ->> 'key' NOT IN ('open_no_bids', 'bids_to_award', 'offer_to_accept')), '[]'::jsonb)
)
WHERE jsonb_typeof("summary" -> 'lines') = 'array';

UPDATE "WorkAlert"
SET "summary" = "summary"
  #- '{counts,open_no_bids}' #- '{counts,bids_to_award}' #- '{counts,offer_to_accept}'
  #- '{past,open_no_bids}' #- '{past,bids_to_award}' #- '{past,offer_to_accept}'
  #- '{reason,lines,open_no_bids}' #- '{reason,lines,bids_to_award}' #- '{reason,lines,offer_to_accept}'
WHERE "summary" -> 'counts' ?| ARRAY['open_no_bids', 'bids_to_award', 'offer_to_accept']
   OR "summary" -> 'past' ?| ARRAY['open_no_bids', 'bids_to_award', 'offer_to_accept']
   OR "summary" -> 'reason' -> 'lines' ?| ARRAY['open_no_bids', 'bids_to_award', 'offer_to_accept'];
