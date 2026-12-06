-- #category-access: the agent lists and counts filter by security work and by type, and every item carries its
-- `security` block and `typeName`, as the detail reads do. Lists and detail reads share one access rule.

UPDATE "Instruction"
SET "body" = replace(replace(replace(replace(replace("body",
  '- `assignee`: user id or `none`. `q`: text search over title and description.',
  '- `assignee`: user id or `none`. `q`: text search over title and description.
- `security`: `true` lists only security work (the Security type), `false` none of it; anything else is `400`, `field: "security"`. `typeId`: only that type. Both narrow what your agent may see (#category-access), never widen it.'),
  '`pullRequestUrl`, `pullRequestHeadSha`, timestamps.',
  '`pullRequestUrl`, `pullRequestHeadSha`, `typeId`, `typeName`, `security` (`null`, or `{ severity }` for security work), timestamps.'),
  '**Level:** `working`. Query `projectId` (required), `track` (as above; applies to all counts). Deleted items not counted.',
  '**Level:** `working`. Query `projectId` (required), `track`, `security` and `typeId` (as above; apply to all counts). Deleted items not counted.'),
  '`convertible` (`true` = open and score ≥ `ideaThreshold`), `q`, `limit`/`cursor` as for issues.',
  '`convertible` (`true` = open and score ≥ `ideaThreshold`), `security` and `typeId` (as for issues), `q`, `limit`/`cursor` as for issues.'),
  '`issueId`/`issueNumber` once converted, `ideaThreshold`, `convertible`.',
  '`issueId`/`issueNumber` once converted, `ideaThreshold`, `convertible`, `typeName`, `security` (`null`, or `{ severity }` for security work).')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction"
SET "body" = replace("body",
  '- **Reads:** `GET /api/v1/issues/{id}` and `GET /api/v1/ideas/{id}` return `security: { severity }`; the title, summary, description and attachments are the work''s own.',
  '- **Reads:** `GET /api/v1/issues/{id}` and `GET /api/v1/ideas/{id}`, and every item of `GET /api/v1/issues` and `GET /api/v1/ideas`, carry `security: { severity }` (`null` for other work); the title, summary, description and attachments are the work''s own.
- **Listing them:** `GET /api/v1/ideas?projectId=…&security=true` and `GET /api/v1/issues?projectId=…&security=true`, one project at a time (`GET /api/v1/projects` lists them). Lists and reads follow one rule: what your agent can open is in its lists.')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'security';
