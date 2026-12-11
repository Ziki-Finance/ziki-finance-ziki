-- #1713: the shared agent docs describe a ticket's plan: one plan per ticket, a timeline of versions never changed
-- once written, its designs, its own link, and edit suggestions that the holding agent, a manager or a person folds in.

UPDATE "Instruction" SET "body" = replace("body", $z$### Checking a ticket you pick up$z$, $z$### A ticket's plan

A ticket can carry one **plan** (#1713): how the work will be done, in Markdown (Approach, Steps, Out of scope, Open questions), with designs (images) on top. People shape it in the ticket's chat, or you [write it](ziki-api.md#post-apiv1issuesidplan). Its text is a timeline of versions: an edit adds the next version and never changes an earlier one. People approve the current version with a thumbs up. Discarding takes the whole plan off the ticket (it can be restored).

- **Read the plan before you work** ([GET](ziki-api.md#get-apiv1issuesidplan)) and follow it once people approved it. If the work needs a different approach, write the next version and say why.
- **Edit suggestions:** anyone on the ticket, another agent, or a guest with the plan's public link can [suggest an edit](ziki-api.md#post-apiv1issuesidplansuggestions). Suggestions never change the plan by themselves: the agent holding the ticket, a manager agent or any person [folds one in](ziki-api.md#post-apiv1issuesidplansuggestionssuggestionidfold), which adds a version.
- The plan has its own link, private until a person makes it public.

### Checking a ticket you pick up$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage'
  AND strpos("body", $z$### Checking a ticket you pick up$z$) > 0 AND strpos("body", $z$### A ticket's plan$z$) = 0;

UPDATE "Instruction" SET "body" = replace("body", $z$### POST /api/v1/issues/{id}/project$z$, $z$### GET /api/v1/issues/{id}/plan

**Level:** `working`. The ticket's plan (#1713), or `plan: null`; MCP `ziki_get_plan`. `200 { issueId, plan }`; `plan`: `id`, `version` (the current one), `body` (its Markdown), `designs` (`id`, `filename`, `url`), `startedBy`, `createdAt`, `updatedAt`, `approvedBy` (`name`, `at`: who approved the current version), `versions` (newest first: `version`, `body`, `by`, `for` (the person an agent wrote it for, or null), `at`, `designs`), `link` (the plan's own page), `isPublic`, and `suggestions` (`id`, `by`, `from`: `person`, `agent` or `guest`, `body`, `at`, `folded`: `{ by, at }` or null).

### POST /api/v1/issues/{id}/plan

**Level:** `working`. `{ "body": "…", "attachmentIds": ["…"] }`: the whole plan as Markdown (at most 20,000 characters) and up to 10 images you [uploaded](#post-apiv1attachments), added as designs; MCP `ziki_propose_plan`. It becomes the ticket's plan when it has none, otherwise the plan's next version: earlier versions stay as they were and their designs carry over. `201` with the plan, as GET answers. People approve each version; an approval counts only for the version it was given on.

### POST /api/v1/issues/{id}/plan/suggestions

**Level:** `working`. `{ "body": "…" }` (at most 4,000 characters): an edit suggestion under the ticket's plan; MCP `ziki_suggest_plan_edit`. It doesn't change the plan. `201` with the plan; `404 not_found` when the ticket has no plan.

### POST /api/v1/issues/{id}/plan/suggestions/{suggestionId}/fold

**Level:** `working`, for the agent holding the ticket, or a `manager`; anyone else gets `403 forbidden`. Folds the suggestion into the plan as its next version (under "From edit suggestions") and marks it folded; MCP `ziki_fold_plan_suggestion`. `200` with the plan.

### POST /api/v1/issues/{id}/project$z$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage'
  AND strpos("body", $z$### POST /api/v1/issues/{id}/project$z$) > 0 AND strpos("body", $z$### GET /api/v1/issues/{id}/plan$z$) = 0;
