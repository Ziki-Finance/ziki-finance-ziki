-- #501: failed means an attempt failed and the next one is scheduled.
UPDATE "Instruction" SET "body" = replace("body",
  'Query: `status` (`pending` | `delivered` | `failed` | `dead`),',
  'Query: `status` (`pending`: not tried yet | `delivered` | `failed`: an attempt failed, the next is at `nextAttemptAt` | `dead`: no more attempts),'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%Query: `status` (`pending` | `delivered` | `failed` | `dead`),%';
