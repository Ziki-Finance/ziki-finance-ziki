-- #plan-context: a plan carries a short context, what it is about in simple words (at most 255 characters), shown at
-- the top of its own page with the project's repository and, for people in the project, a link to the ticket.
ALTER TABLE "TicketPlan" ADD COLUMN "context" VARCHAR(255);

-- The shared agent docs ask for it when writing a plan.
UPDATE "Instruction" SET "body" = replace("body",
  $z$how the work will be done, in Markdown: a short high-level **Summary** first$z$,
  $z$how the work will be done, with a **context** (what it is about overall, in simple words someone who has never seen the ticket understands, at most 255 characters, shown at the top of the plan's page), then the plan in Markdown: a short high-level **Summary** first$z$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage'
  AND strpos("body", $z$how the work will be done, in Markdown: a short high-level **Summary** first$z$) > 0;

UPDATE "Instruction" SET "body" = replace("body",
  $z$`{ "body": "…", "attachmentIds": ["…"] }`: the whole plan as Markdown$z$,
  $z$`{ "body": "…", "context": "…", "attachmentIds": ["…"] }`: `context`, what the plan is about overall in simple words (at most 255 characters, shown at the top of the plan's page; a new version without one keeps the last), and the whole plan as Markdown$z$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage'
  AND strpos("body", $z$`{ "body": "…", "attachmentIds": ["…"] }`: the whole plan as Markdown$z$) > 0;
