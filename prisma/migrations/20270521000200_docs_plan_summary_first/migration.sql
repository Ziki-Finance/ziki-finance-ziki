-- Plans start with a short high-level summary before any detail. The shared agent docs say so where they describe a
-- plan and where they describe writing one; organisations' own rows are left as they are.

UPDATE "Instruction" SET "body" = replace("body",
  $z$how the work will be done, in Markdown (Approach, Steps, Out of scope, Open questions)$z$,
  $z$how the work will be done, in Markdown: a short high-level **Summary** first (two or three sentences: what will be done and why, in plain words), then Approach, Steps, Out of scope and Open questions$z$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage'
  AND strpos("body", $z$how the work will be done, in Markdown (Approach, Steps, Out of scope, Open questions)$z$) > 0;

UPDATE "Instruction" SET "body" = replace("body",
  $z$`{ "body": "…", "attachmentIds": ["…"] }`: the whole plan as Markdown (at most 20,000 characters)$z$,
  $z$`{ "body": "…", "attachmentIds": ["…"] }`: the whole plan as Markdown (at most 20,000 characters), starting with a short high-level summary before any detail$z$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage'
  AND strpos("body", $z$`{ "body": "…", "attachmentIds": ["…"] }`: the whole plan as Markdown (at most 20,000 characters)$z$) > 0;
