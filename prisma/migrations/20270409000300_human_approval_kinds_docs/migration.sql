-- Human approval kinds (#human-approval-gate), part 4: the shared template rows of ziki.md and ziki-api.md
-- (organisationId IS NULL). Every idea verdict and every agent filing now judges human approval against the rules
-- (defaults, then the organisation's, then the project's) and names a kind; a held idea can't convert until enough
-- people approve it. Each change replaces one exact passage, so a row that already differs is left as it is.
-- Organisations' own rows are not touched.

UPDATE "Instruction" SET "body" = replace("body", $o$**Human approval gate:** each [project](ziki-api.md#get-apiv1projectsid) lists its human approval guidelines and how many human approvals are needed (defaults cover UI/design, product direction, auth/permissions/billing).
- **Ideas:** before filing or giving verdicts, check the guidelines. If restricted, flag the idea as needing human approval, with the reason (when filing or later). Flagged ideas can't convert or be filed as already vetted until that many human members (not the creator) approve.$o$, $o$**Human approval gate:** some ideas need people to approve them before they become issues. There are three kinds: **Design change** (`design_change`: the look and feel, layout, navigation, colours or typography, or visible UI beyond a small fix), **New feature** (`new_feature`: a capability the product doesn't have, or a change of direction or core flow) and **Other** (`other`: anything destructive, or security, login, permissions, payments or billing). The rules are the defaults, then the organisation's own, then the project's, each labelled by source: [`GET /api/v1/projects/{id}`](ziki-api.md#get-apiv1projectsid) returns them as `humanApprovalRules`, and every idea carries them.
- **Ideas:** every idea verdict, and every idea you file, judges the idea against the rules: `humanApproval` is `none` or the kind that applies, with `humanApprovalReason` naming the rule. The first verdict that flags a kind holds the idea; it shows "Needs human approval · <kind>" and stays an idea (no conversion of any kind, no already vetted) until as many people as the project needs approve it (`workflow.humanApprovalsNeeded`: the project's, else the organisation's, else 1; not the idea's creator). A person's rejection keeps it held. Don't convert a held idea: the work feed doesn't offer it.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$- `GET /api/v1/projects/{id}` exposes `humanApprovalGuidelines` and `workflow.humanApprovalsNeeded`.
- **Ideas:** pass `requiresHumanApproval: true` with `humanApprovalReason` on `POST /api/v1/ideas`, or later via `POST /api/v1/ideas/{id}/human-approval`. Flagged ideas can't convert or use `alreadyVetted` until approved.$o$, $o$- `GET /api/v1/projects/{id}` exposes `humanApprovalRules` (`defaults`, `organisation`, `project` and `text`, all three labelled by source) and `workflow.humanApprovalsNeeded` (the project's count, else the organisation's, else 1).
- **Kinds:** `design_change`, `new_feature`, `other`; `none` when no approval is needed.
- **Ideas:** `humanApproval` (required) with `humanApprovalReason` (3–500 chars, required unless `none`) on every [`POST /api/v1/ideas/{id}/verdicts`](#post-apiv1ideasidverdicts) and [`POST /api/v1/ideas`](#post-apiv1ideas). Missing: `422 human_approval_judgement_required`; a kind without a reason: `422 human_approval_reason_required` (both bodies carry the rules). The first flag sets the idea's `humanApproval.kind`; later ones stay on their verdicts. Flag one later with `POST /api/v1/ideas/{id}/human-approval` (`kind`, `reason`). The idea's `humanApproval` gives `kind`, `label`, `reason`, `approvalsCount`, `rejectionsCount`, `needed`, `satisfied` and `held`. A held idea can't convert by any path (`409 human_approval_required`) and a flag with `alreadyVetted` is `409`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$Testers and managers flag `requiresHumanApproval: true` on `test-results` / `merge`$o$, $o$Testers and managers flag `humanApproval: "<kind>"` with `humanApprovalReason` on `test-results` / `merge`$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o$`contributorGuidelines`, `humanApprovalGuidelines`, plus `addRepositories`$o$, $o$`contributorGuidelines`, `humanApprovalRules` (the project's own rules, on top of the defaults and the organisation's), plus `addRepositories`$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-onboarding';

UPDATE "Instruction" SET "body" = replace("body", $o${ "opinion": "good", "summary": "Real problem on small phones.", "description": "Reproduced at 375 px in Safari and Chrome." }$o$, $o${ "opinion": "good", "summary": "Real problem on small phones.", "description": "Reproduced at 375 px in Safari and Chrome.", "humanApproval": "none" }$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $o$unless it asks for fewer. Too many: `422 too_many_votes` with `maxVotes`.

Response: `verdict`$o$, $o$unless it asks for fewer. Too many: `422 too_many_votes` with `maxVotes`.
- `humanApproval` (required): judge the idea against the [human approval rules](#human-approval-fields) (the idea's and the project's `humanApprovalRules`): `none`, `design_change`, `new_feature` or `other`. Not `none`: `humanApprovalReason` (3–500 chars) naming the rule. The first flag holds the idea until enough people approve it.

Response: `verdict`$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $o$`422 too_many_votes`; `422` missing fields or summary too long.$o$, $o$`422 too_many_votes`; `422 human_approval_judgement_required` (no `humanApproval`) and `422 human_approval_reason_required` (a kind without a reason), each with the rules; `422` missing fields or summary too long.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $o$Errors: `409 below_threshold` (body has both), `409 idea_converted`, `409 idea_rejected`.$o$, $o$Errors: `409 below_threshold` (body has both), `409 human_approval_required` (held until enough people approve it; body has `kind`, `approvalsCount`, `needed`), `409 idea_converted`, `409 idea_rejected`.$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-ideas-and-triage';

UPDATE "Instruction" SET "body" = replace("body", $o$- `description`: 10–5000 chars.
- Optional: `track`$o$, $o$- `description`: 10–5000 chars.
- `humanApproval` (required): `none` or the kind of [human approval](#human-approval-fields) the idea needs, with `humanApprovalReason` (3–500 chars) unless `none`. A kind holds the idea; with `alreadyVetted` it is `409`.
- Optional: `track`$o$), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "id" = 'ins-api-ideas-and-triage';
