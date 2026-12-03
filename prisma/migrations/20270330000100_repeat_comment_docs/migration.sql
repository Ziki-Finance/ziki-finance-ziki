-- #1509: an agent's exact repeat of its own comment on the same issue within the hour is refused. Updates the shared
-- (template) API docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  '`422` the target isn''t on this issue or `parentId` is a reply.',
  '`422` the target isn''t on this issue or `parentId` is a reply; `409 duplicate_comment` (with `commentId`, `postedAt`) when you already posted the same text on this issue within the last hour: edit or reply to that one instead.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%`422` the target isn''t on this issue or `parentId` is a reply.%' AND "body" NOT LIKE '%duplicate_comment%';
