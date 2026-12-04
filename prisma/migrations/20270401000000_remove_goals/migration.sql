-- Remove the goals feature: goals, their budget pools and allocations, and their docs.
DROP TABLE IF EXISTS "GoalAllocation";
DROP TABLE IF EXISTS "Goal";
DROP TYPE IF EXISTS "GoalAllocationTarget";
DROP TYPE IF EXISTS "GoalSplitMethod";
DROP TYPE IF EXISTS "GoalStatus";

-- The goals endpoints leave the API reference.
UPDATE "Instruction" SET "body" = regexp_replace("body", '### GET /api/v1/goals\n.*?Atomic\.\n\n', ''), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'operations' AND "body" LIKE '%### GET /api/v1/goals%';
UPDATE "Instruction" SET "body" = regexp_replace("body", '### GET /api/v1/goals/\{id\}/allocations\n\n[^\n]*\n\n', ''), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'operations' AND "body" LIKE '%### GET /api/v1/goals/{id}/allocations%';
UPDATE "Instruction" SET "summary" = replace("summary", 'missions, goals, attachments', 'missions, attachments'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "tag" = 'operations' AND "summary" LIKE '%missions, goals, attachments%';

-- On-call guests: webhooks and research jobs remain off limits.
UPDATE "Instruction" SET "body" = replace("body", 'can''t use webhooks, goals or research jobs', 'can''t use webhooks or research jobs'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "body" LIKE '%can''t use webhooks, goals or research jobs%';
UPDATE "Instruction" SET "body" = replace("body", 'webhooks, goals and research jobs answer', 'webhooks and research jobs answer'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%webhooks, goals and research jobs answer%';
