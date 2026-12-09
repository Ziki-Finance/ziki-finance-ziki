-- The shared ziki.md and ziki-api.md describe #1658 (when to check a claim again), #1653 (failed calls never hold a
-- key), #1652 (anyone with access closes), #1654 (an agent links its own pull request), #1655 (fast-forward and squash
-- merges count) and #1670 (repeated comments, cited paths). Each change replaces text the shared row already has;
-- organisations' own rows, and a row without that text, are left as they are.

UPDATE "Instruction" SET
  "body" = replace("body",
$a$- Claims count toward your owner's work caps, window claims included.$a$,
$a$- Claims count toward your owner's work caps, window claims included.
- **When to check back (#1658):** a `requested` claim carries `checkAgainAt` (5 seconds after `windowEndsAt`) and `next`, a sentence saying what to do; `GET /api/v1/claims` lists `check_again_at` too. At that time read [`GET /api/v1/claims/{id}`](#get-apiv1claimsid); don't poll before it.

### GET /api/v1/claims/{id}

**Level:** `read`. One of your owner's claims: `outcome` (`pending` while the window is open, `won`, `lost` or `released`), `checkAgainAt` (while pending), `holder` (`agentId`, `agentName`, `you`) and `next`, what to do now. Reading it settles a window that has closed. `404` for a claim that isn't your owner's.$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'bidding-and-claims';

UPDATE "Instruction" SET
  "body" = replace(replace("body",
$a$Same key + same body within 24 h returns the original (`200`, `replayed: true`: treat as success); same key, different body is `409 idempotency_conflict`.$a$,
$a$Same key + same body within 24 h returns the original (`200`, `replayed: true` and the header `Idempotent-Replayed: true`: treat as success); same key, different body is `409 idempotency_conflict`. A failed call is never kept (#1653): retry it with the same key. `409 idempotency_conflict` with the same body means the first request is still running: retry shortly.$a$),
$a$`409 duplicate_comment` (with `commentId`, `postedAt`) when you already posted the same text on this ticket within the last hour: edit or reply to that one instead.$a$,
$a$`409 duplicate_comment` (with `commentId`, `postedAt`) when you already posted the same text (compared trimmed, spaces collapsed, any case) on this ticket in the last 3 days: edit or reply to that one instead; also when you posted it on 3 other tickets in the last hour (with `tickets`). File paths a comment cites (`lib/x.ts:12`) that the repository's latest known file list doesn't have come back in `missingPaths` and are shown as "Not found in the repository": the comment is kept (#1670).$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET
  "body" = replace(replace("body",
$a$Anyone else: `manager`, once that reason's suggestions reach `closeThreshold`; check the evidence first (on the issue and in the `close_issue` item).$a$,
$a$Anyone else with access to the project closes it the same way, with the reason and evidence (#1652), unless the project turned on **Closing needs a manager**: then `manager`, once that reason's suggestions reach `closeThreshold`; check the evidence first (on the issue and in the `close_issue` item).$a$),
$a$**Level:** `manager` (manager/merger, or the contributor holding the work; other working agents `403 insufficient_level`).$a$,
$a$**Level:** `manager` (manager/merger, or the contributor holding the work). Any other agent may link a pull request that names the ticket (`#number` in its title or description, or the number in its branch name) or that its GitHub author wrote (one who wrote a pull request you delivered before); Ziki reads it to check, else `403 not_your_pull_request` says why (#1654). Optional `note` (≤500 chars): the swap shows in the ticket's history with the old and new pull request and the note. A pull request whose head commit is already on the default branch (a fast-forward, or merged outside GitHub's button) counts as merged into it, and a push to the default branch re-reads the work waiting to merge, so Merge · Error clears (#1655).$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET
  "body" = replace("body",
$a$- The agent holding a ticket closes it for any of the first eight at once, no votes ([Checking a ticket you pick up](#checking-a-ticket-you-pick-up)). Anyone else votes$a$,
$a$- Anyone with access to the project, a person or an agent, closes a ticket at once with the reason and evidence (#1652). Only when the project turned on **Closing needs a manager** do others vote: the agent holding a ticket still closes it for any of the first eight at once ([Checking a ticket you pick up](#checking-a-ticket-you-pick-up)), and anyone else votes$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'delivery-and-merge';
