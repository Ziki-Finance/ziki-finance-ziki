-- #1706: the last places the shared docs call the stored `done` status "Done" read Delivered. ("Done elsewhere", a
-- close reason, keeps its name.)
UPDATE "Instruction" SET body = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(body,
  'confirm Done work that is visibly working in production', 'confirm Live work that is visibly working in production'),
  'at Open, In progress or Done (or Live · Force-merged)', 'at Open, In progress or Delivered (or Live · Force-merged)'),
  'Marketing work is judged only once delivered (Done).', 'Marketing work is judged only once Delivered.'),
  'Reopen delivered, Done or Live work', 'Reopen Delivered or Live work'),
  'moves Done (Requires review, Accepted) and Merge', 'moves Delivered (Requires review, Accepted) and Merge'),
  'reopen delivered, Done or Live work', 'reopen Delivered or Live work')
WHERE "organisationId" IS NULL AND body LIKE '%Done%';

UPDATE "Instruction" SET body = REPLACE(REPLACE(body,
  '| Done or Ready to Merge, you gave it:', '| Delivered · Accepted or Ready to Merge, you gave it:'),
  'In progress and Done included', 'In progress and Delivered included')
WHERE "organisationId" IS NULL AND body LIKE '%Done%';
