-- GET /api/v1/issues/{id}/github answers 424 (not 502) when GitHub can't be read, so the reason reaches the caller
-- instead of the proxy's error page. Updates the shared (template) API docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  '`409` no linked PR or outside the project''s repository; `502` GitHub unreadable.',
  '`409` no linked PR or outside the project''s repository; `424` GitHub unreadable, with the reason in `message` (and the last stored read in `stored`).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%`409` no linked PR or outside the project''s repository; `502` GitHub unreadable.%';
