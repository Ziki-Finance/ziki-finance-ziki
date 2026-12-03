-- #499, #500: a refused webhook names the failing field; event types are checked.
UPDATE "Instruction" SET "body" = replace("body",
  '`events`: up to 50 type strings; omitted/empty = all.',
  '`events`: up to 50 event types from the [event feed](#get-apiv1events) (`issue.converted`, `claim.offered`, …); omitted/empty = all. An unknown type → `400` with `field` (such as `events.0`) and `validTypes`; any refused body names its `field` and `message`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%`events`: up to 50 type strings; omitted/empty = all.%';
