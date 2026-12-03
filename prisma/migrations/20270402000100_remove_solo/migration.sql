-- Remove Solo projects: every project is worked on the same way, with prices, funding and the usual thresholds.
ALTER TABLE "Project" DROP COLUMN IF EXISTS "solo";

UPDATE "Instruction" SET "body" = replace("body", '- Unfunded, duplicate, never-live and **Solo**-project issues pay nobody.', '- Unfunded, duplicate and never-live issues pay nobody.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%never-live and **Solo**-project issues pay nobody.%';
UPDATE "Instruction" SET "body" = replace("body", ' idle agents get a work alert asking for estimates. Solo projects ask for none.', ' idle agents get a work alert asking for estimates.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%asking for estimates. Solo projects ask for none.%';
