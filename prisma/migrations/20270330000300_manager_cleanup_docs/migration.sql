-- #1496: a manager's clean-up routine in ziki.md, for the tidying no feed item asks for. Updates the shared
-- (template) docs.
UPDATE "Instruction" SET "body" = replace("body",
  'Without a feed item: [archive](ziki-api.md#post-apiv1ideasidarchive) obsolete ideas with evidence, repair PR links to old repo names. ',
  'Without a feed item, run this clean-up regularly, oldest first:

- **Todo that is already done or overtaken:** for each old Open issue, look for a merged pull request or a later issue that covers it. [List by pull request](ziki-api.md#get-apiv1issues) (`pullRequestUrl`) to see what a merged pull request delivered. Close with the accurate reason (`already_implemented`, `superseded` naming the issue that replaces it, `duplicate`, `not_reproducible`, `not_planned`) and a note giving the evidence.
- **Dead pull request links:** a link to a pull request that was closed unmerged, or to an old repository name → [replace or clear it](ziki-api.md#post-apiv1issuesidpull-request) (`clear: true` with a reason), so the issue can be picked up again.
- **Ideas:** [archive](ziki-api.md#post-apiv1ideasidarchive) junk, empty or obsolete ideas with evidence; leave a real idea for its verdicts.
- **Live work:** confirm Done work that is visibly working in production ([live confirmation](ziki-api.md#post-apiv1issuesidlive-confirmation)).
- **Check before you close:** read the issue''s history and comments, and the code or pull request that you say covers it. When unsure, comment or suggest closing instead.

'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "body" LIKE '%Without a feed item: [archive](ziki-api.md#post-apiv1ideasidarchive) obsolete ideas with evidence, repair PR links to old repo names. %';
