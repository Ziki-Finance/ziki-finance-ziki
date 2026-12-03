-- #491: issue reads carry the assigned person's id and name.
UPDATE "Instruction" SET "body" = replace("body",
  '`status`, `assigneeId`, `areaId`, `reporterId`,',
  '`status`, `assigneeId`, `assignee` (`id`, `name`, or `null`), `areaId`, `reporterId`,'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%`status`, `assigneeId`, `areaId`, `reporterId`,%';
UPDATE "Instruction" SET "body" = replace("body",
  '`deliverBy`; `null` if nobody. No `assignee` object or `labels`.',
  '`deliverBy`; `null` if nobody. `assignee`: the assigned person''s `id` and `name`, or `null` (never an email). No `labels`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%No `assignee` object or `labels`.%';
