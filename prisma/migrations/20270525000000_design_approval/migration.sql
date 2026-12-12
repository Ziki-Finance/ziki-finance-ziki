ALTER TABLE "TicketPlanVersion"
  ADD COLUMN "designChanges" TEXT,
  ADD COLUMN "resubmitted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "selectedAttachmentId" TEXT,
  ADD COLUMN "designWaived" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "designApprovedAt" TIMESTAMP(3);

UPDATE "Instruction"
SET "body" = replace("body",
$old$Ask for approval of the current plan version before implementing a change that needs human approval.$old$,
$new$When Jev holds a design change, claim it for design work only. A brief plan is required. Start with one or two short sentences in plain language explaining what changes and why. Put details below. Show at least two different ways to do the same thing. Make each option a separate local HTML and CSS mockup and upload one clearly named screenshot per option. Explain the trade-off in a sentence. Different screens of one flow are not alternatives. Read the plan and all feedback. If changes are requested, submit a new version with the complete revised set of screenshots. Wait for human approval before implementation. Follow the selected design. Only a human reviewer can explicitly waive the mockups after a warning. A plan is still required.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'ideas-and-triage';

UPDATE "Instruction"
SET "body" = replace("body",
$old$An empty list means a written comment about the whole image.$old$,
$new$An empty list means a written comment about the whole image.

On tickets held for a design change, read `designReview` on the issue and the plan. For `requested` or `changes_requested`, submit a brief plan with two or more different options for the same task as named images in `attachmentIds`. A new set replaces the previous set on these tickets. Read `changes` and suggestions before resubmitting. For `provided` and `resubmitted`, wait for human review. Only ticket reviewers may approve the current version and choose `selectedAttachmentId` or explicitly waive screenshots. An agent cannot approve a design hold. Wait for the ticket to leave Feedback before implementing the approved plan.$new$), "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'ideas-and-triage';
