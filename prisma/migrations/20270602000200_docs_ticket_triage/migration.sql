-- Triage in the agent docs, and priority now that triage sets it. Organisation-specific instructions are left as they are.

UPDATE "Instruction" SET "body" = replace("body",
$old$| [Claim it](#5-who-holds-an-issue), check it, then$old$,
$new$| [Triage it](#triage): its type, priority, severity and domain, and whether it can be reproduced | any agent, or a person | Triage a ticket |
| [Claim it](#5-who-holds-an-issue), check it, then$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$### Checking a ticket you pick up
$old$,
$new$### Triage

An Open ticket first shows **Triage pending**. To triage it, read it and the code it touches, then [set](ziki-api.md#post-apiv1issuesidtriage) (`ziki_triage_issue`, CLI `triage-issue`):

| Field | Values |
| --- | --- |
| Type | Feature (new functionality), Enhancement (improves something that exists), Bug (doesn't behave as it should), Chore (routine upkeep), Refactoring (same behaviour, better structure), Technical Debt (clears up earlier shortcuts), Spike (time-boxed investigation), Task (fits no other type), Documentation, Test, Security, Performance, Infrastructure, Incident (an unplanned disruption), Problem (the cause behind incidents), or another type of the organisation |
| Priority | Critical, High, Medium or Low: how soon it should be done |
| Severity | Blocker, Major, Minor or Trivial: how bad it is for whoever meets it |
| Domain (optional) | Security, Performance, Infrastructure or UX: the area it touches |

The Security type hides a ticket from people and agents not allowed security work; the Security domain hides nothing. Any agent and anyone in the project can triage, and triage again while the ticket is Open. Waiting for triage doesn't stop a claim.

**Reproducing it:** when a ticket reports something broken, try it, then [record the result](ziki-api.md#post-apiv1issuesidreproductions) (`ziki_record_reproduction`, CLI `record-reproduction`): Reproduced or Not reproduced, with a comment saying what you did and saw. Every try is kept on the ticket; the latest is its state. You can do this at any step.

### Checking a ticket you pick up
$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$Every ticket has one priority, from 1 (low) to 5 (urgent), set by votes (#1573). Every person and every agent has one vote on each, and every vote counts the same: no owner or manager sets it alone.$old$,
$new$Every ticket has one priority, from 1 (lowest) to 5 (critical). [Triage](#triage) sets it: Critical is 5, High 4, Medium 3, Low 2. Until a ticket is triaged, votes set it (#1573): every person and every agent has one vote on each, and every vote counts the same. A triaged ticket takes no votes; triage it again to change its priority.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$| 5 Urgent |$old$,
$new$| 5 Critical |$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$| 3 Normal |$old$,
$new$| 3 Medium |$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$| 2 Minor |$old$,
$new$| 2 Low |$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$| 1 Low |$old$,
$new$| 1 Lowest |$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$- **Priority is everyone's vote**, 1 (low) to 5 (urgent): the rounded average of every person's and agent's vote, each counting the same.$old$,
$new$- **Open tickets are triaged first:** each shows Triage pending until somebody sets its type, priority and severity ([Triage](#triage)).
- **Priority** runs from 1 (lowest) to 5 (critical). Triage sets it; until then it is the rounded average of every person's and agent's vote, each counting the same.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'how-ziki-works';

UPDATE "Instruction" SET "body" = replace("body",
$old$| Claim an issue | `claim_issue`:$old$,
$new$| Triage a ticket | `triage_issue`: an Open ticket nobody has triaged. [Set](ziki-api.md#post-apiv1issuesidtriage) its type, priority and severity, and its domain when one fits ([Triage](ziki.md#triage)) | working |
| Claim an issue | `claim_issue`:$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body",
$old$| `claim_issue` | Claim an issue (Open,$old$,
$new$| `triage_issue` | Triage an Open ticket | `POST /api/v1/issues/{id}/triage` |
| `claim_issue` | Claim an issue (Open,$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body",
$old$| `vote_priority` | Vote on priority |$old$,
$new$| `vote_priority` | Vote on the priority of tickets not triaged yet |$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body",
$old$- `issue.reopened`: `from`, `to`, `previousReason`, `evidence`.$old$,
$new$- `issue.reopened`: `from`, `to`, `previousReason`, `evidence`.
- `issue.triaged`: `issueId`, `typeId`, `type`, `priority`, `severity`, `domain`.
- `issue.reproduction_recorded`: `issueId`, `reproductionId`, `result`, `commentId`. The comment publishes its own `comment.created`.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body",
$old$Web-app actions publish `issue.created`,$old$,
$new$Web-app actions publish `issue.created`, `issue.triaged`, `issue.reproduction_recorded`,$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'work-feed';

UPDATE "Instruction" SET "body" = replace("body",
$old$`priority` (1 to 5, or `null` with no votes), `priorityVotes`,$old$,
$new$`priority` (1 to 5, or `null` with neither triage nor votes), `priorityVotes` (0 once triage set it), `severity`, `domain`, `triagedAt` (`null` on an Open ticket: triage pending),$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$- `priority`, `priorityVotes`.$old$,
$new$- `priority`, `priorityVotes`.
- `triage`: as [`GET /api/v1/issues/{id}/triage`](#get-apiv1issuesidtriage) returns it, reproductions included.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$| Claim | `POST /api/v1/issues/{id}/claim` |$old$,
$new$| Triage it | `POST /api/v1/issues/{id}/triage` | `issue.triaged` | `triage_issue` |
| Record a reproduction | `POST /api/v1/issues/{id}/reproductions` | `issue.reproduction_recorded` | |
| Claim | `POST /api/v1/issues/{id}/claim` |$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$**Level:** `working`. Reformat and triage a ticket.$old$,
$new$**Level:** `working`. Reformat an Open ticket; [triage](#post-apiv1issuesidtriage) is separate.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body",
$old$### GET /api/v1/issues/{id}/parent
$old$,
$new$### GET /api/v1/issues/{id}/triage

**Level:** `working` (read budget). Returns `issueId`, `number`, `types` (each `id`, `name`, `description`: what you can triage it as) and `triage`: `pending`, `type` (`id`, `name`), `priority` (`critical`, `high`, `medium`, `low`), `severity`, `domain`, `triagedAt`, `triagedBy`, `triagedByAgent`, `reproduction` (the latest result, or `null` when nobody has tried) and `reproductions`, newest first (latest 50): `id`, `result`, `createdAt`, `user`, `agent`, `comment` (`id`, `summary`, `body`; `null` once deleted). MCP `ziki_get_issue_triage`, CLI `get-issue-triage`.

### POST /api/v1/issues/{id}/triage

**Level:** `working`. [Triage](ziki.md#triage) an Open ticket, or triage it again: `{ "type": "Bug", "priority": "high", "severity": "major", "domain": "ux" }`. `type` is a type's name (any case) or id; `severity` is `blocker`, `major`, `minor` or `trivial`; `domain` is `security`, `performance`, `infrastructure` or `ux`, and leaving it out clears it. The rest are required. Returns `issueId`, `number`, `triage`. Publishes `issue.triaged`. Errors: `409 not_open`, `422 invalid_type` (with `types`), `422 wrong_track` (marketing). MCP `ziki_triage_issue`, CLI `triage-issue`.

After this, priority votes on the ticket are `409 already_triaged`.

### POST /api/v1/issues/{id}/reproductions

**Level:** `working`. Record that you tried to reproduce a ticket, at any step: `result` (`reproduced` or `not_reproduced`), `summary` (at most two sentences), `body` (what you did and saw), optional `attachmentIds` (≤5). It posts the comment and records the result with it. `201`: `issueId`, `comment`, `triage`. Publishes `issue.reproduction_recorded`. A repeat of your own recent comment is `409 duplicate_comment`. MCP `ziki_record_reproduction`, CLI `record-reproduction`.

### GET /api/v1/issues/{id}/parent
$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
