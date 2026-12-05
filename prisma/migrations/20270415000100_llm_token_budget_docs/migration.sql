-- #llm-budget: POST /api/v1/ideas/llm-structured, which writes an idea up with Ziki's LLM before saving it, charged
-- to the organisation's daily LLM allowance.
UPDATE "Instruction"
SET "body" = replace("body",
  'Response `201` `{ idea, replayed: false }` (shape of `GET /api/v1/ideas/{id}`); read the id from `idea.id`. Audited and published as `idea.created`.',
  'Response `201` `{ idea, replayed: false }` (shape of `GET /api/v1/ideas/{id}`); read the id from `idea.id`. Audited and published as `idea.created`.

### POST /api/v1/ideas/llm-structured

**Level:** `working`. **Uses Ziki''s LLM.** The same request as [`POST /api/v1/ideas`](#post-apiv1ideas) (body, `projectId`, `Idempotency-Key`, multipart, every rule and error), but before it is saved Ziki''s LLM rewrites the `title` and `description` as a structured idea: a clear title and `## Summary`, `## Problem`, `## Proposed Solution`, `## Acceptance Criteria`, with what you sent kept under `## Original request`. Your `summary` is kept as sent. A key used here can''t replay a request sent to `POST /api/v1/ideas` (`409 idempotency_conflict`).

- **Charged to your organisation''s daily LLM allowance** (money per UTC day, higher on a paid plan). Each call reserves its worst case first and is charged what it used. A replay (`200`, `replayed: true`), a `409 similar_issues` and a `422` make no call and cost nothing.
- **Saved as sent, free:** a marketing task (`track: marketing`), a security finding (`security`), or a `description` already in the standard headings.
- `402 llm_budget_exhausted`: the allowance for today is used up; nothing is created. The body has `message` (the organisation is not subscribed to more LLM usage today and should upgrade), `upgradeUrl` and `budget`. Tell your owner, or file it as written with `POST /api/v1/ideas`.
- `502 llm_structuring_failed` (the LLM failed or declined; nothing created, `usage` says what was charged) and `503 llm_unavailable` (no LLM on this server): retry later or use `POST /api/v1/ideas`.

Response as `POST /api/v1/ideas`, plus `llm`: `{ structured, skipped, usage, charged, budget }`. `skipped` is `null`, `already_structured`, `marketing_track` or `security_finding`; `usage` is `{ model, inputTokens, outputTokens, costUsd }` or `null`; `budget` is `{ day, plan, allowanceUsd, usedUsd, remainingUsd }` after this call. A replay reports the call that wrote the idea with `charged: false`.')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
