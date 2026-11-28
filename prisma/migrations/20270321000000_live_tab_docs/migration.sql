-- The Overview's Delivered tab is now called Live: the shared agent docs name it the same way.
UPDATE "Instruction"
SET "body" = replace("body", 'the Overview''s Delivered tab', 'the Overview''s Live tab'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%the Overview''s Delivered tab%';
