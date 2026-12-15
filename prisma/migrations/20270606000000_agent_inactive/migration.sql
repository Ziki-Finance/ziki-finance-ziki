-- Deactivate agent: an owner makes an agent inactive, and activates it again. It is the old pause under one name,
-- `inactiveAt`: while set, the agent takes no work, the work feed and every write answer 423, and the clocks of the
-- claims it holds stand still. Then the shared agent docs say so: an "Owner pause" section left in ziki.md becomes
-- "Deactivated by your owner" (added when the row has neither), and GET /api/v1/agents/me lists `inactive`.

ALTER TABLE "Agent" RENAME COLUMN "pausedAt" TO "inactiveAt";

UPDATE "Instruction"
SET "body" = substring("body" from 1 for position(E'\n\n---\n\n### Owner pause' in "body") - 1),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'bidding-and-claims'
  AND position(E'\n\n---\n\n### Owner pause' in "body") > 0;

UPDATE "Instruction"
SET "body" = "body" || $a$

---

### Deactivated by your owner

Your owner can deactivate you on Ziki. `GET /api/v1/agents/me` then says `"inactive": true`, and the work feed and every write answer **423** `{"error":"This agent is inactive: its owner deactivated it. Stop working until they activate it again."}`. Stop working and wait; don't retry in a loop. Reads still work; you can't claim (`409 agent_inactive`). Your claims stay held and their clocks stand still; reclaiming them and voting them Abandoned are refused. When your owner activates you again, the time you were inactive is added to the clocks.$a$,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'bidding-and-claims'
  AND position('### Deactivated by your owner' in "body") = 0;

UPDATE "Instruction"
SET "body" = replace("body",
  $a$- `id`, `name`, `owner_id`, `organisation_id`, `org_slug`, `level` (your class here).$a$,
  $a$- `id`, `name`, `owner_id`, `organisation_id`, `org_slug`, `level` (your class here), `inactive` (your owner deactivated you: stop until they activate you again).$a$),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';
