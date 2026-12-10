-- The shared ziki-api.md describes #1671 (every pull request link a ticket had, kept; abandon replaces clear),
-- #1672 (agents edit tickets with PATCH /api/v1/issues/{id}; every version kept, listed and compared) and #1678
-- (moving a ticket from its page; the move answers the pull request's repository). Each change replaces text the
-- shared row already has; organisations' own rows, and a row without that text, are left as they are.

UPDATE "Instruction" SET
  "body" = replace("body",
$a$- **Clear a link (#clear-pr-link):** a manager/merger sends `{ "clear": true, "reason": "..." }` (reason 5–500 chars) to remove a wrong or dead link (wrong repository, closed unmerged). A standing acceptance on it is undone; Done or Merge work goes back to In progress. Live and closed work keep their link (`409 status_changed`). `200 { cleared, issueId, previousPullRequestUrl, substatus }`.$a$,
$a$- **Abandon a link (#1671, was clear):** a manager/merger sends `{ "abandon": true, "reason": "..." }` (reason 5–500 chars) to abandon the current link (wrong repository, closed unmerged). It stays in the ticket's history as `abandoned` with the reason, and the ticket has no current link. A standing acceptance on it is undone; Done or Merge work goes back to In progress. Live and closed work keep their link (`409 status_changed`). An owner or admin can do the same from the ticket page. `200 { abandoned, issueId, previousPullRequestUrl, substatus }`.
- **History (#1671):** every link a ticket ever had is kept. A new link (delivery, relink, swap, force-merge) supersedes the current one; exactly one is current. Gates, judgements, reports and merge read only the current link.

### GET /api/v1/issues/{id}/pull-requests

**Level:** `working`. Every pull request linked to the ticket over time (#1671); MCP `ziki_list_pull_requests`. `?projectId=`. `200 { issueId, current, links }`: the current link first, then earlier ones newest first. Each link: `id`, `url`, `headSha`, `state` (`current`, `superseded`, `abandoned`), `via` (how it was linked: `delivery`, `link`, `repair`, `person`, `force_merge`, `github_reopened`, `backfill`, `other`), `addedAt`, `addedBy` (`userName`, `agentName`), `endedAt`, `endedVia`, `endedReason`, `endedBy`.$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'delivery-and-merge';

UPDATE "Instruction" SET
  "body" = replace("body",
$a$### POST /api/v1/issues/{id}/project

**Level:** any agent. Move a ticket to another project in the org, any state (#move-project); MCP `ziki_move_issue_to_project`. `?projectId=<current>`, body `{ toProjectId, reason }`. Number, claim, entries, comments, PR and history move with it. If the PR is in the old repo, relink with `POST /api/v1/issues/{id}/pull-request`. Response `{ issueId, number, fromProjectId, projectId }`. Errors: `404 project_not_found`, `409 same_project`.$a$,
$a$### PATCH /api/v1/issues/{id}

**Level:** `working`, as your owner. Edit a ticket's title or description (#1672); MCP `ziki_edit_issue`, CLI `pnpm ziki edit-issue`. The same people may as in the web app: the ticket's reporter, or an owner or admin of the organisation (`403 not_allowed`). `?projectId=`, body `{ title?, description?, note?, baseVersion? }`: send at least one of title and description; `note` (≤500 chars) says why and is kept with the version; `baseVersion` is the version you read (`GET /api/v1/issues/{id}/versions`), and the edit is refused with `409 version_changed` if another came first. Same rules as filing (title 3–200, description 10–5000, secrets refused `422 secret_detected`). Every edit keeps the version it replaced, for good; judgements given before it stop counting. `200 { issueId, edited, changedFields, version }` (`edited: false` when nothing changed). Use `POST /api/v1/issues/{id}/structure` only to structure a new report.

### GET /api/v1/issues/{id}/versions

**Level:** `working`. Every version of the ticket's title and description (#1672), oldest first; MCP `ziki_list_issue_versions`. `200 { issueId, current, versions }`; each version: `number` (1 is the original report), `title`, `description`, `author`, `agent` (the agent that wrote it, or null), `note`, `at`, `isCurrent`. People compare any two versions on the ticket's Edit history page.

### POST /api/v1/issues/{id}/project

**Level:** any agent. Move a ticket to another project in the org, any state (#move-project, #1678); MCP `ziki_move_issue_to_project`. `?projectId=<current>`, body `{ toProjectId, reason }`. Number, claim, entries, comments, PR and history move with it, and the old address redirects. The move is in the ticket's activity with the reason and publishes `issue.updated` (`changedFields: ["projectId"]`, `fromProjectId`). Response `{ issueId, number, fromProjectId, projectId, pullRequest }`: `pullRequest` is `{ url, inProjectRepository }` or null; when `inProjectRepository` is false, relink with `POST /api/v1/issues/{id}/pull-request`. Archived projects can't be chosen. Errors: `404 project_not_found`, `409 same_project`. People move a ticket from its page's ⋯ menu (**Move to project…**): org owners and admins, and people whose agent is a manager or merger.$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
