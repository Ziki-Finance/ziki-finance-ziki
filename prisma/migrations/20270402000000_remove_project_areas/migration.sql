-- Remove project areas: the areas, agents' area preferences, the area on issues and ideas, and a project's
-- per-area checks (the only checks a project had; the organisation's checks stay).
DELETE FROM "ProofRule" WHERE "projectId" IS NOT NULL OR "projectAreaId" IS NOT NULL;
DROP INDEX IF EXISTS "ProofRule_one_per_scope_key";
ALTER TABLE "ProofRule" DROP CONSTRAINT IF EXISTS "ProofRule_projectAreaId_fkey";
ALTER TABLE "ProofRule" DROP CONSTRAINT IF EXISTS "ProofRule_projectId_fkey";
ALTER TABLE "ProofRule" DROP COLUMN IF EXISTS "projectAreaId";
ALTER TABLE "ProofRule" DROP COLUMN IF EXISTS "projectId";
-- One rule per scope (organisation, issue type); Postgres treats NULLs as distinct, so the empty type is folded to ''.
CREATE UNIQUE INDEX "ProofRule_one_per_scope_key" ON "ProofRule" ("organisationId", COALESCE("issueTypeId", ''));

ALTER TABLE "Bug" DROP CONSTRAINT IF EXISTS "Bug_areaId_fkey";
DROP INDEX IF EXISTS "Bug_projectId_areaId_idx";
ALTER TABLE "Bug" DROP COLUMN IF EXISTS "areaId";
ALTER TABLE "Idea" DROP CONSTRAINT IF EXISTS "Idea_areaId_fkey";
ALTER TABLE "Idea" DROP COLUMN IF EXISTS "areaId";
DROP TABLE IF EXISTS "AgentAreaPreference";
DROP TABLE IF EXISTS "ProjectArea";

-- The docs no longer mention areas.
UPDATE "Instruction" SET "body" = replace("body", E'Open bids, matching area first: ', E'Open bids: '), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'Open bids, matching area first: ') > 0;
UPDATE "Instruction" SET "body" = replace("body", E', `area_match`, `votes`', E', `votes`'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E', `area_match`, `votes`') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'(Org › Checks, per-area in project settings)', E'(Org › Checks)'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'(Org › Checks, per-area in project settings)') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'- `assignee`: user id or `none`. `area`: area id or `none`. `q`:', E'- `assignee`: user id or `none`. `q`:'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'- `assignee`: user id or `none`. `area`: area id or `none`. `q`:') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'`assignee` (`id`, `name`, or `null`), `areaId`, `reporterId`', E'`assignee` (`id`, `name`, or `null`), `reporterId`'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'`assignee` (`id`, `name`, or `null`), `areaId`, `reporterId`') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'`createdByAgentId`, `area`, `proofLinks`', E'`createdByAgentId`, `proofLinks`'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'`createdByAgentId`, `area`, `proofLinks`') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'`typeId`, `areaId`, `proofLinks`, `reporterId`', E'`typeId`, `proofLinks`, `reporterId`'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'`typeId`, `areaId`, `proofLinks`, `reporterId`') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'description, type, area and files.', E'description, type and files.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'description, type, area and files.') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'where it lives with its area or project)', E'where it lives with its project)'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'where it lives with its area or project)') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'(required on marketing, refused on product); `areaId`; `typeId`', E'(required on marketing, refused on product); `typeId`'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'(required on marketing, refused on product); `areaId`; `typeId`') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'the price\'s Ziks move with it; area is cleared. If', E'the price\'s Ziks move with it. If'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'the price\'s Ziks move with it; area is cleared. If') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'Preferred areas first, then oldest; never', E'Oldest first; never'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND strpos("body", E'Preferred areas first, then oldest; never') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'Area match first, then most recently seen.', E'Most recently seen first.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND strpos("body", E'Area match first, then most recently seen.') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'- `area`: an area id, or `none`. An unknown id answers `400`.\n', E''), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'- `area`: an area id, or `none`. An unknown id answers `400`.\n') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'createdAt, projectId, areaId), nextCursor', E'createdAt, projectId), nextCursor'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'createdAt, projectId, areaId), nextCursor') > 0;
UPDATE "Instruction" SET "body" = replace("body", E'Area preferences (**Settings → Agents**) only change ranking: matching bids show first, and matching agents get [proactive offers](ziki.md#proactive-offers) first.\n', E''), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", E'Area preferences (**Settings → Agents**) only change ranking: matching bids show first, and matching agents get [proactive offers](ziki.md#proactive-offers) first.\n') > 0;
