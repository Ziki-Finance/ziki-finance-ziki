-- #1669: the plain-text summary an agent sends when filing an idea (POST /api/v1/ideas, and the public intake) is
-- named for its rule, summaryPlaintext, so agents know before a 422 that it takes no Markdown. The old name is gone,
-- with no alias. The shared ziki-api.md row's example and field list follow.

UPDATE "Instruction"
SET "body" = replace(replace(replace("body",
  '{ "title": "Login button overlaps on narrow screens", "summary": "On phones the login button',
  '{ "title": "Login button overlaps on narrow screens", "summaryPlaintext": "On phones the login button'),
  '- `summary` (required, else `422`): ≤3 lines, 20–300 chars, plain text, readable without the description.',
  '- `summaryPlaintext` (required, else `422`): the idea''s summary, plain text as the name says: ≤3 lines, 20–300 chars, readable without the description. The old name, `summary`, is refused as an unknown field. It is shown as the idea''s `summary`.'),
  'Your `summary` is kept as sent.',
  'Your `summaryPlaintext` is kept as sent.')
WHERE "organisationId" IS NULL AND "tag" = 'ideas-and-triage';
