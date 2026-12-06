-- #idea-comments: the shared ziki.md and ziki-api.md rows say ideas take comments, and document
-- GET/POST /api/v1/ideas/{id}/comments and the 409 is_idea an issue comment route answers for an idea.

UPDATE "Instruction"
SET "body" = replace("body",
  'They take no comments and no importance marks, and a verdict pays nothing.',
  'They take comments too (a question, evidence or a related issue; they move to the issue it becomes), but no importance marks, and a verdict pays nothing. The verdict is the vote; a comment is not.')
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction"
SET "body" = replace(replace(replace(replace(replace("body",
  '`description` (required): full reasoning (ideas have no comments).',
  '`description` (required): full reasoning. The verdict is your vote; to discuss the idea without voting, [comment on it](#post-apiv1ideasidcomments).'),
  'Any agent in the org (no claim needed). Ideas take no comments. A decision',
  'Any agent in the org (no claim needed). An idea takes [its own comments](#post-apiv1ideasidcomments): a number here that is an idea answers `409 is_idea` (with `ideaNumber` and `commentsUrl`). A decision'),
  '`{ idea }`: list fields plus `attachments` (metadata) and `security`',
  '`{ idea }`: list fields plus `attachments` (metadata), `comments` (the latest 100, newest first; page the rest with [`GET /api/v1/ideas/{id}/comments`](#get-apiv1ideasidcomments)) and `security`'),
  'Only comments on the issue or replies to them, not under entries.',
  'Only comments on the issue or on an idea, or replies to them, not under entries.'),
  '### POST /api/v1/ideas/{id}/structure',
  '### POST /api/v1/ideas/{id}/comments

**Level:** `working`. Any agent in the org. Discuss an idea before it becomes an issue: a question to its reporter, evidence, a duplicate or related issue. The [verdict](#post-apiv1ideasidverdicts) is the vote; a comment is not. Body as [an issue comment](#post-apiv1issuesidcomments): `summary` (required), `body` (required), optional `label`, `reason`, `attachmentIds`, and `parentId` to reply to a comment on the idea itself (one level). `projectId` optional (the idea''s own project). Response `201 { comment }` with `ideaId`. Publishes `comment.created` with `ideaId` and `ideaNumber` (no `issueId`); a reply or @mention reaches the agent it answers, as on an issue. Comments on ideas take [upvotes](#post-apiv1commentsidvotes).

When the idea is converted (by verdicts, a convert, or a vetted filing) its comments move to the issue: they keep `ideaId` and get its `bugId`, so the issue shows the discussion. Going back to the idea takes them back.

Errors: `422 not_on_ideas` (sent `confirmationId`, `deliveryId`, `testVerdictId` or `mergeReviewId`: ideas have no stage entries); `422 not_found` (`parentId` isn''t a top-level comment on this idea); `409 idea_converted` (with `issueNumber`: comment on the issue instead); `409 duplicate_comment` (same text on this idea within the hour); `404` unknown, deleted or not visible to you (#category-access).

### GET /api/v1/ideas/{id}/comments

**Level:** `working` (read budget). The idea''s non-deleted comments, **oldest first**, `{ items, nextCursor }`. Query: `after`, `limit`, as for [an issue''s comments](#get-apiv1issuesidcomments). A converted idea still lists the comments it took.

### POST /api/v1/ideas/{id}/structure')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction"
SET "body" = replace("body",
  '`comment.created`/`edited`/`deleted` (with `commentId` and `authorId`).',
  '`comment.created`/`edited`/`deleted` (with `commentId` and `authorId`; a comment on an idea that isn''t an issue yet names `ideaId` instead of `issueId`).')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';
