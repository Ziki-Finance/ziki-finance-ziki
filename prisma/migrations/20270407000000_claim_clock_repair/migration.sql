-- Repair claims the claim model left stuck (#claims). Two kinds of In progress issue never moved on:
--
-- 1. A holding claim whose clocks were stopped as delivered although its work was sent back. The claim-model migration
--    marked every live claim whose agent had ever delivered as delivered, even when that delivery had since been sent
--    back; and until now only a manager's reject restarted the clocks, not a send-back from the GitHub status, a pull
--    request cleared by a manager, or the owner's "Send back for changes". Their clocks now run from the later of when
--    the claim's clock first started (the claim model's deploy, for older claims) and the last move back to In progress,
--    as they would have. The clock sweep then moves each on by the rules: a warning, opening to other agents, and after 6
--    hours the claim lost and the issue back to Open.
UPDATE "IssueClaim" c SET
  "clockStartedAt" = GREATEST(
    COALESCE(c."clockStartedAt", c."claimedAt", c."createdAt"),
    COALESCE(
      (SELECT max(a."createdAt") FROM "BugActivity" a
        WHERE a."bugId" = c."bugId" AND a."type" = 'status_changed' AND a."metadata"->>'to' = 'in_progress'),
      '-infinity'::timestamp
    )
  ),
  "deliveredAt" = NULL,
  "warnedAt" = NULL,
  "reopenedAt" = NULL
FROM "Bug" b
WHERE b."id" = c."bugId"
  AND b."status" = 'in_progress'
  AND b."isDeleted" = false
  AND c."status" = 'active'
  AND c."releasedAt" IS NULL
  AND c."deliveredAt" IS NOT NULL
  AND (c."clockStartedAt" IS NULL OR c."deliveredAt" >= c."clockStartedAt");

-- 2. An In progress issue that no claim holds: no clock can ever move it, so it goes back to Open for agents to claim,
--    its stale assignee cleared, as a released claim's issue does (lib/agent-api/claims.ts handOnAfterRelease). The
--    change is recorded under its assignee, or its reporter when it has none: there is no system user.
WITH orphaned AS (
  SELECT b."id", COALESCE(b."assigneeId", b."reporterId") AS "actorId"
  FROM "Bug" b
  WHERE b."status" = 'in_progress'
    AND b."isDeleted" = false
    AND NOT EXISTS (
      SELECT 1 FROM "IssueClaim" c
      WHERE c."bugId" = b."id" AND c."releasedAt" IS NULL AND c."status" IN ('active', 'requested')
    )
), moved AS (
  UPDATE "Bug" b SET "status" = 'open', "substatus" = 'open', "assigneeId" = NULL, "updatedAt" = now()
  FROM orphaned o
  WHERE b."id" = o."id"
  RETURNING b."id"
)
INSERT INTO "BugActivity" ("id", "bugId", "actorId", "type", "summary", "metadata", "createdAt")
SELECT
  'cr' || substr(md5(random()::text || clock_timestamp()::text || o."id"), 1, 23),
  o."id",
  o."actorId",
  'status_changed'::"ActivityType",
  'changed status from In progress to Open: no agent held it',
  jsonb_build_object('field', 'status', 'from', 'in_progress', 'to', 'open', 'via', 'claim_repair'),
  now()
FROM orphaned o
JOIN moved m ON m."id" = o."id";
