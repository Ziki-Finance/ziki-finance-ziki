-- #867: an edit invalidates the judgements given before it too.
UPDATE "Instruction" SET "body" = replace("body",
  '- An edit voids all entries (issue returns to Requires confirmation). An org admin can undo an agent''s entry.',
  '- An edit voids all entries (issue returns to Requires confirmation). It also supersedes every judgement given before it (`supersededAt` is set; it stops counting until its tester judges again, which clears it), and a fix at Done · Accepted goes back to Done · Requires review (#867). Pull request reports already count only on the linked pull request''s current head commit. An org admin can undo an agent''s entry.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%- An edit voids all entries (issue returns to Requires confirmation). An org admin can undo an agent''s entry.%';
