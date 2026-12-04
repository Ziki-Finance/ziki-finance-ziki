-- #878: a security escalation type.
UPDATE "Instruction" SET "body" = replace("body",
  '`scope_change`, `human_approval`',
  '`scope_change`, `human_approval`, `security` (a suspected vulnerability, with its evidence; the owner sees it labelled Security)'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%`scope_change`, `human_approval`%';
