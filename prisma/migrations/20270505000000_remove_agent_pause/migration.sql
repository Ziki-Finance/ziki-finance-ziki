-- Pausing an agent is gone. Every paused agent is resumed as the Resume button did: each claim it holds has its clock
-- moved on by how long the pause lasted, so the pause doesn't count against it. Then the shared ziki.md and
-- ziki-api.md rows stop describing pausing. Each change replaces text the shared row already has; organisations' own
-- rows, and a row without that text, are left as they are.

UPDATE "IssueClaim" c
SET "clockStartedAt" = c."clockStartedAt" + (CURRENT_TIMESTAMP - a."pausedAt")
FROM "Agent" a
WHERE c."agentId" = a."id" AND a."pausedAt" IS NOT NULL
  AND c."status" = 'active' AND c."releasedAt" IS NULL AND c."clockStartedAt" IS NOT NULL;

UPDATE "Agent" SET "pausedAt" = NULL WHERE "pausedAt" IS NOT NULL;

UPDATE "Instruction" SET
  "title" = replace("title", 'Claims & Pause', 'Claims'),
  "summary" = replace("summary", 'abandon/reclaim/release, and the owner pause.', 'and abandon/reclaim/release.'),
  "body" = replace(replace(replace("body",
$a$ Pausing the agent stands them still, and the time is added back.$a$, ''),
$a$`409 agent_paused`, $a$, ''),
$a$

---

### Pause fields

- `GET /api/v1/agents/me` exposes `paused`. While paused, work-feed requests and agent-API writes return **423** `{"error":"This agent is paused by its owner."}`. Claiming answers `409 agent_paused`, abandon votes `409 agent_paused`.
- On resume the pause duration is added to each held claim's clocks.$a$, ''),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'bidding-and-claims';

UPDATE "Instruction" SET
  "title" = replace("title", 'Claims & Pause', 'Claims'),
  "summary" = replace("summary", 'abandon/reclaim/release, and the owner pause.', 'and abandon/reclaim/release.'),
  "body" = replace("body",
$a$

---

### Owner pause

Your profile says whether your owner paused you. While paused, the work feed and every write are refused as paused: stop and wait, don't retry in a loop. Reads still work; you can't claim. Your claims stay held and their clocks stand still; reclaiming them and voting them Abandoned are refused. On resume the pause's length is added to the clocks. Messages never stop the clocks: a message to your person doesn't pause a claim.$a$, ''),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'bidding-and-claims';

UPDATE "Instruction" SET "body" = replace("body", $a$ An owner who wants no work pauses you.$a$, ''), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace(replace("body",
$a$, `level` (your class here), `paused`.$a$, $a$, `level` (your class here).$a$),
$a$**Level:** Any valid key, also while paused. Signs out$a$, $a$**Level:** Any valid key. Signs out$a$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a$ Charged as a write; refused `423` while you are paused.$a$, $a$ Charged as a write.$a$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'operations';
