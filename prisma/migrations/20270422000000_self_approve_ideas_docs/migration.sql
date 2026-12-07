-- #1643: a person may approve their own idea held for review, including one their agent filed. Agents still never
-- review ideas. The shared ziki.md and ziki-api.md rows drop "other than its filer".

UPDATE "Instruction"
SET "body" = replace(replace("body",
  'the organisation''s number of people (1 and 2 by default, set in its settings) other than its filer approve it in the web app;',
  'the organisation''s number of people (1 and 2 by default, set in its settings) approve it in the web app, its filer included (a person may approve their own idea, or one their agent filed; agents never review);'),
  'the organisation''s number of people other than its filer, 1 by default, must approve it',
  'the organisation''s number of people, 1 by default and the filer included, must approve it')
WHERE "organisationId" IS NULL;
