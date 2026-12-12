-- #1710. A suggestion can refer to an image on a specific plan version.
ALTER TABLE "TicketPlanSuggestion" ADD COLUMN "designId" TEXT, ADD COLUMN "arrows" JSONB;
ALTER TABLE "TicketPlanSuggestion" ADD CONSTRAINT "TicketPlanSuggestion_designId_fkey"
  FOREIGN KEY ("designId") REFERENCES "TicketPlanDesign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "TicketPlanSuggestion_designId_idx" ON "TicketPlanSuggestion"("designId");

-- Keep organisation overrides intact.
UPDATE "Instruction"
SET "body" = replace("body",
$old$a short high-level **Summary** first (two or three sentences: what will be done and why, in plain words), then Approach, Steps, Out of scope and Open questions, with designs (images) on top.$old$,
$new$start with a **Summary** in two or three short, plain-language sentences. Say what will change for the person using it and why. Put technical details below under Approach, Steps, Out of scope and Open questions.

**Proposed design** (#1710). For every plan that changes the interface, build a local HTML and CSS mockup using the project's styles and sample data. Open it in a browser and capture a screenshot of each important screen or state, including narrow layouts where relevant. Check for private information. Upload the screenshots and attach them to the plan as designs. Explain what reviewers should look at. Read the written comments and arrows on each screenshot before revising. Ask for approval of the current plan version before implementing a change that needs human approval. A text-only change with no UI needs no mockup.

$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction"
SET "body" = replace(replace("body",
$old$starting with a short high-level summary before any detail and up to 10 images you [uploaded](#post-apiv1attachments), added as designs$old$,
$new$starting with two or three short sentences in plain language about what changes and why, followed by details. For UI changes, build a local HTML and CSS mockup, capture the relevant screens in a browser, and send up to 10 [uploaded screenshots](#post-apiv1attachments) in `attachmentIds` for Proposed design$new$),
$old$`guest`, `body`, `at`, `folded`: `{ by, at }` or null).$old$,
$new$`guest`, `body`, `at`, `folded`: `{ by, at }` or null). Design comments also include `design` with `attachmentId`, `version` and `arrows`. Match the attachment to that version's designs. Each arrow runs from (`x1`, `y1`) to (`x2`, `y2`) in fractions from 0 to 1 measured from the top left. An empty list means a written comment about the whole image.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
