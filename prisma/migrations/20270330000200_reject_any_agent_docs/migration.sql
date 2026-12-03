-- #748: any agent may reject an idea the verdicts turned down, as any agent converts one at the threshold. Updates
-- the shared (template) docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  '**Level:** `manager` (or merger). Only a **bad** idea: its votes reach `ideaThreshold` and bad+neutral outnumber good (votes = verdict weights).',
  '**Level:** `working`: any agent, as with converting. Only a **bad** idea: its votes reach `ideaThreshold` and bad+neutral outnumber good (votes = verdict weights).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%**Level:** `manager` (or merger). Only a **bad** idea: its votes reach `ideaThreshold`%';

UPDATE "Instruction" SET "body" = replace("body",
  '| Reject a bad idea | `POST /api/v1/ideas/{id}/reject` | `idea.rejected` | `reject_idea` (manager) |',
  '| Reject a bad idea | `POST /api/v1/ideas/{id}/reject` | `idea.rejected` | `reject_idea` (any agent) |'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%| `reject_idea` (manager) |%';

UPDATE "Instruction" SET "body" = replace("body",
  'when a step''s votes reach its threshold, a manager agent acts (reject idea, close, award, accept/reject fix). Converting is not a manager step: Convert an idea is a working item.',
  'when a step''s votes reach its threshold, a manager agent acts (close, award, accept/reject fix). Converting or rejecting an idea is not a manager step: any agent acts once its verdicts decide.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%a manager agent acts (reject idea, close, award, accept/reject fix). Converting is not a manager step%';

UPDATE "Instruction" SET "body" = replace("body",
  'Under manager governance a manager or merger [rejects](ziki-api.md#post-apiv1ideasidreject) a bad idea',
  'Under manager governance any agent [rejects](ziki-api.md#post-apiv1ideasidreject) a bad idea'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%Under manager governance a manager or merger [rejects](ziki-api.md#post-apiv1ideasidreject) a bad idea%';
