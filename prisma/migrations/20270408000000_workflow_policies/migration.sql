-- Workflow gates (#workflow-gates): an organisation sets the idea vote threshold, the issue confirmations and the
-- human approvals for its projects, and a project may set its own. A project's null inherits the organisation's;
-- the organisation's null is the built-in default (no idea vote or confirmation gate, and one human approval when
-- the organisation has more than one member). Zero turns a gate off.

ALTER TABLE "Organisation"
  ADD COLUMN "defaultIdeaThreshold" INTEGER CHECK ("defaultIdeaThreshold" BETWEEN 0 AND 100),
  ADD COLUMN "defaultConfirmationsNeeded" INTEGER CHECK ("defaultConfirmationsNeeded" BETWEEN 0 AND 5),
  ADD COLUMN "defaultIdeaApprovalsNeeded" INTEGER CHECK ("defaultIdeaApprovalsNeeded" BETWEEN 0 AND 10),
  ADD COLUMN "defaultHumanApprovalsNeeded" INTEGER CHECK ("defaultHumanApprovalsNeeded" BETWEEN 0 AND 10),
  ADD COLUMN "defaultHumanApprovalGuidelines" TEXT;

-- A project's gates become optional: a new project (a row created with no values) inherits the organisation's.
ALTER TABLE "ProjectWorkflow"
  ALTER COLUMN "confirmationsNeeded" DROP NOT NULL,
  ALTER COLUMN "confirmationsNeeded" DROP DEFAULT,
  ALTER COLUMN "ideaThreshold" DROP NOT NULL,
  ALTER COLUMN "ideaThreshold" DROP DEFAULT,
  ALTER COLUMN "humanApprovalsNeeded" DROP NOT NULL,
  ALTER COLUMN "humanApprovalsNeeded" DROP DEFAULT,
  ADD COLUMN "ideaApprovalsNeeded" INTEGER;

-- Zero now means "off". NOT VALID: the bounds hold for every write from now on without failing the deploy on an
-- out-of-range value written before (the app has always kept them in range).
ALTER TABLE "ProjectWorkflow" DROP CONSTRAINT "ProjectWorkflow_confirmationsNeeded_check";
ALTER TABLE "ProjectWorkflow"
  ADD CONSTRAINT "ProjectWorkflow_confirmationsNeeded_check" CHECK ("confirmationsNeeded" BETWEEN 0 AND 5) NOT VALID,
  ADD CONSTRAINT "ProjectWorkflow_ideaThreshold_check" CHECK ("ideaThreshold" BETWEEN 0 AND 100) NOT VALID,
  ADD CONSTRAINT "ProjectWorkflow_humanApprovalsNeeded_check" CHECK ("humanApprovalsNeeded" BETWEEN 0 AND 10) NOT VALID,
  ADD CONSTRAINT "ProjectWorkflow_ideaApprovalsNeeded_check" CHECK ("ideaApprovalsNeeded" BETWEEN 0 AND 10);

-- Existing projects keep the gates they have: their own values, and no approval on every idea.
UPDATE "ProjectWorkflow" SET "ideaApprovalsNeeded" = 0;

-- A project with no row used the old built-in defaults (3, 3, 1); give it a row that keeps them.
INSERT INTO "ProjectWorkflow" ("projectId", "confirmationsNeeded", "ideaThreshold", "humanApprovalsNeeded", "ideaApprovalsNeeded", "updatedAt")
SELECT p."id", 3, 3, 1, 0, CURRENT_TIMESTAMP
FROM "Project" p
WHERE NOT EXISTS (SELECT 1 FROM "ProjectWorkflow" w WHERE w."projectId" = p."id");
