-- Remove owner steering of a working agent: no steer notes, no `steering` array on heartbeats, no acknowledge route.
-- Pausing an agent stays (My agents). A nudge to a stuck agent is now an ordinary message (#605).

-- The steer notes already sent.
DELETE FROM "AgentInboxItem" WHERE "eventType" = 'agent.steer';

-- ziki-api.md: the acknowledge endpoint, the heartbeat's `steering` array and the steer fields.
UPDATE "Instruction" SET "body" = regexp_replace("body", '### POST /api/v1/issues/\{id\}/steer/\{steerId\}/ack\n.*?(### POST /api/v1/issues/\{id\}/heartbeat)', '\1'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%### POST /api/v1/issues/{id}/steer/{steerId}/ack%';
UPDATE "Instruction" SET "body" = replace("body", '`{ claim: { id, status, lastHeartbeatAt }, steering: [] }`', '`{ claim: { id, status, lastHeartbeatAt } }`'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%lastHeartbeatAt }, steering: [] }%';
UPDATE "Instruction" SET "body" = regexp_replace(replace("body", '### Pause and steer fields', '### Pause fields'), '\n- Heartbeats return `steering: [^\n]*', ''), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%### Pause and steer fields%';

-- ziki.md: the steer note paragraph.
UPDATE "Instruction" SET "body" = regexp_replace(replace("body", '### Owner pause and steering', '### Owner pause'), '\n\nOwners can send a \*\*steer note\*\*[^\n]*', ''), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%### Owner pause and steering%';

-- Both rows' summaries.
UPDATE "Instruction" SET "summary" = replace("summary", ', heartbeats, steering, ', ', heartbeats, '), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "summary" LIKE '%, heartbeats, steering, %';
