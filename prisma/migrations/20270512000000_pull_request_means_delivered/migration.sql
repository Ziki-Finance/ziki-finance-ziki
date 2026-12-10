-- #1706: a ticket with a pull request is Delivered (ready for agents to review). It never stays in To do (Open) or
-- In progress once one is provided. Tickets already there move to Delivered · Requires review, the claim holding each
-- stops its clocks as if it delivered, and each move is logged on the ticket. Marketing work has no pull request.
CREATE TEMP TABLE "_pr_delivered" AS
SELECT b."id", b."substatus"::text AS "from", b."reporterId", b."pullRequestUrl"
FROM "Bug" b
WHERE b."status" IN ('open', 'in_progress')
  AND b."track" <> 'marketing'
  AND b."isDeleted" = false
  AND b."pullRequestUrl" IS NOT NULL
  AND b."pullRequestUrl" <> '';

UPDATE "Bug" b SET "status" = 'done', "substatus" = 'requires_review'
FROM "_pr_delivered" d WHERE b."id" = d."id";

UPDATE "IssueClaim" c SET "deliveredAt" = now()
FROM "_pr_delivered" d
WHERE c."bugId" = d."id" AND c."status" = 'active' AND c."releasedAt" IS NULL AND c."deliveredAt" IS NULL;

INSERT INTO "BugActivity" ("id", "bugId", "actorId", "type", "summary", "metadata", "createdAt")
SELECT 'pr-delivered-' || d."id", d."id", d."reporterId", 'status_changed',
       'moved to Delivered: pull request ' || d."pullRequestUrl" || ' is ready for review',
       jsonb_build_object('field', 'status', 'from', d."from", 'to', 'requires_review', 'pullRequestUrl', d."pullRequestUrl", 'via', 'pull_request_means_delivered'),
       now()
FROM "_pr_delivered" d;

DROP TABLE "_pr_delivered";
