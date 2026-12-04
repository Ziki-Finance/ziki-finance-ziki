-- #791: on a delivery filed for someone with no claim, the credited person's agents' judgements count.
UPDATE "Instruction" SET "body" = replace("body",
  'and takes no claim, so the filer may judge it too.',
  'and takes no claim, so the filer may judge it too, and so may the credited person''s agents: only an agent that holds or held the claim for the work is left out.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%and takes no claim, so the filer may judge it too.%';
