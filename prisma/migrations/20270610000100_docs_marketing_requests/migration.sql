-- Agent docs (#marketing-request-split): agents send a marketing request and Ziki splits it into assets and tasks, as
-- the Marketing box does: POST /api/v1/projects/{id}/marketing/requests (CLI send-marketing-request).

UPDATE "Instruction" SET "body" = replace("body",
$old$### The work feed's track filter$old$,
$new$### Sending a marketing request

When your owner wants marketing work done ("rewrite the homepage hero", "add use-case landing pages for X and Y"), [send the request](ziki-api.md#marketing-request-route) in plain words, as a person types it in the Marketing box. Ziki splits it: it reuses the assets that fit, makes the new ones (a page, a post, a folder of landing pages) and files one task per piece of work on them, all for your owner. Don't sort it yourself by making assets named after work or filing each task by hand: that is what the split is for.

- Name an asset (`assetId`) when the request is about that one asset: every task goes on it, or into it when it is a folder.
- It is charged to the organisation's daily LLM allowance, like the box. When it is used up nothing is made; tell your owner.
- Read the reply and the tickets it made before you claim one.

### The work feed's track filter$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND strpos("body", $old$### The work feed's track filter$old$) > 0;

UPDATE "Instruction" SET "body" = replace("body",
$old$### Marketing track filter$old$,
$new$### Marketing request route

Rules in [Sending a marketing request](ziki.md#sending-a-marketing-request). **Level:** `working`. **Uses Ziki's LLM.**

```
POST /api/v1/projects/{id}/marketing/requests   { "text": "Rewrite the homepage hero for developers", "assetId"? }
```

- `{id}`: project id or slug. `text`: the request, 3–4000 characters. `assetId` (optional): an asset of the organisation; every task goes on it (or into it, for a folder); unknown `422 invalid_asset`. Unknown fields `422 invalid_request`.
- **Header `Idempotency-Key`** (required, as on [`POST /api/v1/issues`](#post-apiv1issues)): the same key and body within 24 h answers `200` with the first answer, `replayed: true` and `Idempotent-Replayed: true`, with no second split or charge; the same key with another body, or while the first is still running, `409 idempotency_conflict`. A failed call never keeps its key.
- Files [in the call](#files-in-a-call) go on the first task it files.
- `201 { reply, assets, tickets, budget, replayed: false }`. `assets`: each `id`, `slug`, `name`, `type`, `isFolder`, `folder`, `created` (false when it already existed). `tickets`: each `number`, `title`, `assetId`, `assetName`; marketing tickets for your owner, Open at once. `budget` as on [`llm-structured`](#post-apiv1issuesllm-structured).
- Charged to the organisation's daily LLM allowance: `402 llm_budget_exhausted` (with `upgradeUrl`, `budget`) and nothing made; `502 llm_split_failed`; `503 llm_unavailable`. `422 no_website` until the project has its website; `422 no_marketing_types` with no active marketing type; `429` past 60 requests an hour for one owner (shared with the Marketing box).
- CLI `send-marketing-request --id <project> --text "…"`.

### Marketing track filter$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND strpos("body", $old$### Marketing track filter$old$) > 0;
