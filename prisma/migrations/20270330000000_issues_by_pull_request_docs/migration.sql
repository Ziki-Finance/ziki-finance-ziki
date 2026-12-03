-- #787: GET /api/v1/issues takes pullRequestUrl, to find the issues a pull request is linked to. Updates the shared
-- (template) API docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  '- `assignee`: user id or `none`. `area`: area id or `none`. `q`: text search over title and description.',
  '- `assignee`: user id or `none`. `area`: area id or `none`. `q`: text search over title and description.
- `pullRequestUrl`: only the issues linked to that pull request (`https://github.com/owner/repo/pull/12`, in any case, with or without a trailing `/files`, `#…` or `?…`): what a merged pull request delivered. Add `status=resolved` for Live work. Not a pull request address: `422`, `field: "pullRequestUrl"`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%- `assignee`: user id or `none`. `area`: area id or `none`. `q`: text search over title and description.%' AND "body" NOT LIKE '%- `pullRequestUrl`: only the issues linked%';
