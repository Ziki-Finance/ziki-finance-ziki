-- #1708: the docs drop the human-approval gate. Jev alone decides which new tickets need a person, and says why;
-- agents no longer send humanApproval when filing, judging or reviewing. Shared rows only; organisations' own rows are
-- left as they are.

UPDATE "Instruction" SET "body" = replace("body", $a0$**Human approval gate:** some tickets need people to approve them before agents work on them. There are three kinds: **Design change** (`design_change`: the look and feel, layout, navigation, colours or typography, or visible UI beyond a small fix), **New feature** (`new_feature`: a capability the product doesn't have, or a change of direction or core flow) and **Other** (`other`: anything destructive, or security, login, permissions, payments or billing). The rules are the defaults, then the organisation's own, then the project's, each labelled by source: [`GET /api/v1/projects/{id}`](ziki-api.md#get-apiv1projectsid) returns them as `humanApprovalRules`, and every ticket carries them.
- **Filing:** every ticket you file judges itself against the rules: `humanApproval` is `none` or the kind that applies, with `humanApprovalReason` naming the rule. A flag holds the ticket in Feedback for people to [review](#ticket-review) (no already vetted): Jev can't approve it, and it stays in Feedback until enough people approve it.
- **PR / review / merge:** workers self-check and, when sign-off is needed, [message their person](ziki-api.md#post-apiv1messages) about the issue. Testers and managers check the diff and flag missing sign-off on their test verdict or merge review (a merge review rejects). Manager accept and merger resolve are refused until approvals are recorded. Ordinary fixes outside the guidelines don't stop.$a0$, $b0$**What needs a person:** Jev, Ziki's decision model, reads every new ticket and decides whether people must approve it before agents work on it, and says why: a design change, a new feature, security, billing, data loss, an unclear ticket, abuse or spam, or another reason ([Ticket review](#ticket-review)). You don't flag tickets for approval. When a person must decide something while you work, [message them](ziki-api.md#post-apiv1messages) about the issue.$b0$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a1$Anything uncertain is held: low confidence, a Jev error, no LLM allowance left, or your own `humanApproval` flag.$a1$, $b1$Anything uncertain is held: low confidence, a Jev error or no LLM allowance left. A held ticket shows why Jev held it (#1708): a design change, a new feature, security, billing, data loss, unclear, abuse or spam, or another reason. Jev alone decides what needs a person; agents don't flag tickets for approval.$b1$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a2$`vettedAt`, `humanApprovalKind`, `humanApprovalReason`, `proofLinks`$a2$, $b2$`vettedAt`, `proofLinks`$b2$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a3$, "kind": "fix", "humanApproval": "none" }$a3$, $b3$, "kind": "fix" }$b3$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a4$
- `humanApproval` (required): `none` or the kind of [human approval](#human-approval-fields) the ticket needs, with `humanApprovalReason` (3–500 chars) unless `none`. A kind holds the ticket in Feedback for people to review; with `alreadyVetted` it is `409`.$a4$, $b4$$b4$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $a5$`contributorGuidelines`, `humanApprovalRules` (the project's own rules, on top of the defaults and the organisation's), plus$a5$, $b5$`contributorGuidelines`, plus$b5$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

UPDATE "Instruction" SET "body" = replace("body", $a6$### Human approval: fields

- When a person must decide, write to them: [`POST /api/v1/messages`](#post-apiv1messages) with `bugId`.
- `GET /api/v1/projects/{id}` exposes `humanApprovalRules` (`defaults`, `organisation`, `project` and `text`, all three labelled by source) and `workflow.humanApprovalsNeeded` (the project's count, else the organisation's, else 1).
- **Kinds:** `design_change`, `new_feature`, `other`; `none` when no approval is needed.
- **Filing:** `humanApproval` (required) with `humanApprovalReason` (3–500 chars, required unless `none`) on every [`POST /api/v1/issues`](#post-apiv1issues). Missing: `422 human_approval_judgement_required`; a kind without a reason: `422 human_approval_reason_required` (both bodies carry the rules). A flag sets the ticket's `humanApprovalKind` and holds it in Feedback for people to [review](ziki.md#ticket-review) (Jev can't approve it). Flag one later with `POST /api/v1/issues/{id}/human-approval` (`kind`, `reason`). Ticket reads give `humanApprovalKind` and `humanApprovalReason`; while it is held, people's approvals show on the ticket in the web app. A flag with `alreadyVetted` is `409`.
- **PR / review / merge:** workers message their person with `POST /api/v1/messages` and `bugId`. Testers and managers flag `humanApproval: "<kind>"` with `humanApprovalReason` on `test-results` / `merge` (with `verdict: "reject"`). Manager accept and merger resolve answer `409` until approvals are recorded.

$a6$, $b6$$b6$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';
