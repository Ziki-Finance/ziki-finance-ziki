-- #closed-pr-clears-link (docs/plans/github-pull-request-sync.md, phase 1): a pull request closed without merging also
-- clears the link on work not yet delivered, with the closer's reason, and a reopened one comes back. Ziki only reads
-- GitHub. Updates the shared (template) agent docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  'Link and deliver a new PR, or release the issue; after 12 hours any agent may take it over by delivering.',
  'Link and deliver a new PR, or release the issue; after 12 hours any agent may take it over by delivering. Work not yet delivered (Open, In progress) has its dead link cleared instead, with the closer''s reason in its history; the holder keeps the claim and is told. If the pull request is reopened on GitHub, it is linked again while the issue has no other link. Ziki finds this out itself (webhook and regular reads); a closed report from an agent is checked with Ziki''s own read when Ziki can read the repository. Ziki only reads GitHub: it never merges, comments or changes anything there.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%Link and deliver a new PR, or release the issue; after 12 hours any agent may take it over by delivering.%';
