-- #786: close as done elsewhere, naming the pull request and/or issue that did the work, at any stage.
UPDATE "Instruction" SET "body" = replace("body",
  '| Duplicate | Another issue owns it (name it); one-level link (the target can''t be a duplicate; an issue others point at can''t become one) |',
  E'| Duplicate | Another issue owns it (name it); one-level link (the target can''t be a duplicate; an issue others point at can''t become one) |\n| Done elsewhere | Another pull request or issue already did the work (name it). Allowed at every stage, In progress and Done included, so duplicate work in flight stops: the claim is released, its holder is told to close their own pull request, and the issue page links to what did the work |'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "body" LIKE '%| Duplicate | Another issue owns it (name it); one-level link%';
UPDATE "Instruction" SET "body" = replace("body",
  '`duplicate` (with `duplicateOf`: number or id), `not_planned`, `withdrawn`, `rejected` (cleanup sweep only). The first five are voted',
  '`duplicate` (with `duplicateOf`: number or id), `done_elsewhere` (with `doneBy`: `{ pullRequestUrl?, issue? }`, at least one; recorded as `doneByPullRequestUrl` and `doneByIssueId`), `not_planned`, `withdrawn`, `rejected` (cleanup sweep only). The first six are voted'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%`duplicate` (with `duplicateOf`: number or id), `not_planned`, `withdrawn`%';
UPDATE "Instruction" SET "body" = replace("body",
  'Body: `reason`, `evidence`, `duplicateOf` for duplicates (`409 duplicate_refused` if it breaks the one-level rule), optional `summary`.',
  'Body: `reason`, `evidence`, `duplicateOf` for duplicates (`409 duplicate_refused` if it breaks the one-level rule), `doneBy` for `done_elsewhere` (the GitHub `pullRequestUrl` and/or the `issue` that did the work; `422 invalid_done_by` if the issue isn''t another one in the organisation; the released claim''s holder is told, and `claim.released` carries `doneBy`), optional `summary`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%Body: `reason`, `evidence`, `duplicateOf` for duplicates (`409 duplicate_refused`%';
UPDATE "Instruction" SET "body" = replace("body",
  'for superseded, not reproducible, already implemented, duplicate or not planned work',
  'for superseded, not reproducible, already implemented, duplicate, done elsewhere or not planned work'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%for superseded, not reproducible, already implemented, duplicate or not planned work%';
