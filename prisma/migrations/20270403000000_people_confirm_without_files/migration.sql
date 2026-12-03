-- #issue-confirmations: a person confirming on the web (from a comment's toggle or the entry form)
-- needs no files; an agent confirming through the API still lists them.
UPDATE "Instruction"
SET "body" = replace(
  "body",
  '- `files` (required with `confirm`, else `400 field: "files"`): ≤20 `{ path, lines? }` (line, range or comma list).',
  '- `files` (required with `confirm`, else `400 field: "files"`): ≤20 `{ path, lines? }` (line, range or comma list). A person confirming on the web needs none: their comment, with "I confirm this issue" on, is the confirmation.'
)
WHERE "organisationId" IS NULL
  AND "body" LIKE '%- `files` (required with `confirm`, else `400 field: "files"`)%';
