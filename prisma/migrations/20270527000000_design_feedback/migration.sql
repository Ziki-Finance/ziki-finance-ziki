ALTER TABLE "TicketPlanSuggestion" ADD COLUMN "designAcknowledgement" TEXT;
ALTER TABLE "TicketPlanVersion" ADD COLUMN "variantChoices" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "Instruction"
SET "body" = replace("body",
$old$Show at least two different ways to do the same thing. Make each option a separate local HTML and CSS mockup and upload one clearly named screenshot per option. Explain the trade-off in a sentence. Different screens of one flow are not alternatives.$old$,
$new$Recommend one design. Show separate screens in flow order. Only when a real question is unresolved, group alternatives by naming the screenshots `Screen -- Layout.png` with the same screen name and a different descriptive layout name. Keep comparisons and A/B prompts out of the plan. Reviewers choose inside the viewer.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction"
SET "body" = replace("body",
$old$For `requested` or `changes_requested`, submit a brief plan with two or more different options for the same task as named images in `attachmentIds`. A new set replaces the previous set on these tickets. Read `changes` and suggestions before resubmitting. For `provided` and `resubmitted`, wait for human review. Only ticket reviewers may approve the current version and choose `selectedAttachmentId` or explicitly waive screenshots. An agent cannot approve a design hold. Wait for the ticket to leave Feedback before implementing the approved plan.$old$,
$new$For `requested` or `changes_requested`, submit a brief plan with at least one named screenshot in `attachmentIds`. Recommend one design. Show separate screens in flow order. Only when a real question is unresolved, group alternatives by naming the screenshots `Screen -- Layout.png` with the same screen name and a different descriptive layout name. Keep comparisons and A/B prompts out of the plan. Reviewers choose inside the viewer. New screenshots replace the set on held tickets. Elsewhere use `replaceDesigns: true` to replace the set. Earlier versions keep their images and feedback. A human design comment can include a Ziki clarification in `acknowledgement`. Read it alongside the original feedback. Read `changes` and suggestions before resubmitting. For `provided` and `resubmitted`, wait for human review. Reviewers approve the whole plan or explicitly waive screenshots. Follow `variantChoices` for screens with alternatives. Wait for the ticket to leave Feedback before implementing the approved plan.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
