-- #one-gate: Confirm is the one step after delivery. Tickets waiting at the old steps between delivery and Live
-- (Verified, Ready to merge, Merge error, Awaiting release) are Delivered again, waiting for Confirm. Their history says so.

INSERT INTO "BugActivity" ("id", "bugId", "actorId", "type", "summary", "metadata", "createdAt")
SELECT 'onegate_' || b."id", b."id", b."reporterId", 'status_changed'::"ActivityType",
       'Delivered: waiting for Confirm, the one step to Live (the steps between delivery and Live were removed)',
       jsonb_build_object('field', 'status', 'from', b."substatus"::text, 'to', 'requires_review', 'via', 'one_gate'),
       CURRENT_TIMESTAMP
FROM "Bug" b
WHERE b."substatus" IN ('accepted', 'ready_to_merge', 'error', 'awaiting_release') AND b."reporterId" IS NOT NULL;

UPDATE "Bug" SET "status" = 'done', "substatus" = 'requires_review', "updatedAt" = CURRENT_TIMESTAMP
WHERE "substatus" IN ('accepted', 'ready_to_merge', 'error', 'awaiting_release');
