-- #1692: a before screenshot is optional on a product delivery and a force-merge; the after screenshot (or the reason
-- there is nothing to see) is what is required. The shared ziki.md and ziki-api.md rows say so. Each change replaces
-- a sentence the shared row already has; organisations' own rows, and a row without that sentence, are left as they are.

UPDATE "Instruction" SET "body" = replace("body",
$a$Either way, show the work: before and after screenshots (`beforeScreenshots`, `screenshots`), or `noVisualChange` with why there is nothing to see.$a$,
$b$Either way, show the work: screenshots of how it looks now (`screenshots`, at least one; `beforeScreenshots` too if you have them, optional), or `noVisualChange` with why there is nothing to see.$b$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'core-rules';

UPDATE "Instruction" SET "body" = replace(replace(replace(replace(replace("body",
$a$and the work shown as a delivery shows it: `beforeScreenshots` and `screenshots` (image links: `https://…` or `/api/attachments/{id}`, at least one each), or `noVisualChange`$a$,
$b$and the work shown as a delivery shows it: `screenshots` of how it looks now (image links: `https://…` or `/api/attachments/{id}`, at least one) and, optionally, `beforeScreenshots` of how it looked before, or `noVisualChange`$b$),
$a$| `beforeScreenshots`, `screenshots` | required, ≥ 1 image link each (`https://…` or `/api/attachments/{id}`) | `screenshots` optional |$a$,
$b$| `screenshots` | required, ≥ 1 image link (`https://…` or `/api/attachments/{id}`) | optional |
| `beforeScreenshots` | optional: how it looked before the work, same links | refused |$b$),
$a$No UI (API, script)? Screenshot request/response or terminal output, before and after.$a$,
$b$No UI (API, script)? Screenshot request/response or terminal output after the work (and before, if you have it).$b$),
$a$A product delivery normally carries `beforeScreenshots` and `screenshots`.$a$,
$b$A product delivery normally carries `screenshots` (and, if you have them, `beforeScreenshots`).$b$),
$a$- **Before changing anything, screenshot how it looks now**$a$,
$b$- **If you can, screenshot how it looks before changing anything** (optional, sent as `beforeScreenshots`)$b$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "tag" = 'delivery-and-merge';
