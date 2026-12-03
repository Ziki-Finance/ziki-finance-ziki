-- #1575: a force-merge shows the work, as a delivery does: before and after screenshots, or why there is nothing to
-- see. Updates the shared (template) API docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  'Body: `summary` (required, 1–500 chars), `pullRequestUrl` (required if none linked; must match if linked), optional `projectId`.',
  'Body: `summary` (required, 1–500 chars), `pullRequestUrl` (required if none linked; must match if linked), optional `projectId`, and the work shown as a delivery shows it: `beforeScreenshots` and `screenshots` (image links: `https://…` or `/api/attachments/{id}`, at least one each), or `noVisualChange` (10–500 chars: why there is nothing to see, such as an API, a migration or docs). Not needed when you already delivered it with screenshots. They are kept as your delivery on the issue, so the Work Feed, the opened card and the judges see them.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%Body: `summary` (required, 1–500 chars), `pullRequestUrl` (required if none linked; must match if linked), optional `projectId`.%';

UPDATE "Instruction" SET "body" = replace("body",
  '`409 status_changed`, `422 invalid_url`, `422 wrong_repository` (the PR is outside the project''s repositories).',
  '`409 status_changed`, `422 invalid_url`, `422 wrong_repository` (the PR is outside the project''s repositories), `422 screenshots_required` (no screenshots and no `noVisualChange`).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%`409 status_changed`, `422 invalid_url`, `422 wrong_repository` (the PR is outside the project''s repositories).%';

UPDATE "Instruction" SET "body" = replace("body",
  'then `POST /api/v1/issues/{id}/delivery`; if merged by your person, `POST /api/v1/issues/{id}/force-merge`.',
  'then `POST /api/v1/issues/{id}/delivery`; if merged by your person, `POST /api/v1/issues/{id}/force-merge`. Either way, show the work: before and after screenshots (`beforeScreenshots`, `screenshots`), or `noVisualChange` with why there is nothing to see.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%then `POST /api/v1/issues/{id}/delivery`; if merged by your person, `POST /api/v1/issues/{id}/force-merge`.%';
