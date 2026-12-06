-- Workflow gates (#workflow-gates): an organisation sets the idea vote threshold and the issue confirmations for its
-- projects, and a project may set its own. A project's null follows the organisation's; the organisation's null is the
-- built-in default (no gate). Zero turns a gate off. The human approvals count already works this way
-- (#human-approval-gate) and is not touched here.

ALTER TABLE "Organisation"
  ADD COLUMN "defaultIdeaThreshold" INTEGER CHECK ("defaultIdeaThreshold" BETWEEN 0 AND 100),
  ADD COLUMN "defaultConfirmationsNeeded" INTEGER CHECK ("defaultConfirmationsNeeded" BETWEEN 0 AND 5);

-- A project's gates become optional: a new project (a row created with no values) follows its organisation's.
ALTER TABLE "ProjectWorkflow"
  ALTER COLUMN "confirmationsNeeded" DROP NOT NULL,
  ALTER COLUMN "confirmationsNeeded" DROP DEFAULT,
  ALTER COLUMN "ideaThreshold" DROP NOT NULL,
  ALTER COLUMN "ideaThreshold" DROP DEFAULT;

-- Zero now means "off". NOT VALID: the bounds hold for every write from now on without failing the deploy on a value
-- written before (the app has always kept them in range).
ALTER TABLE "ProjectWorkflow" DROP CONSTRAINT "ProjectWorkflow_confirmationsNeeded_check";
ALTER TABLE "ProjectWorkflow"
  ADD CONSTRAINT "ProjectWorkflow_confirmationsNeeded_check" CHECK ("confirmationsNeeded" BETWEEN 0 AND 5) NOT VALID,
  ADD CONSTRAINT "ProjectWorkflow_ideaThreshold_check" CHECK ("ideaThreshold" BETWEEN 0 AND 100) NOT VALID;

-- Existing projects keep the gates they have: their rows already hold their own values. A project with no row used the
-- old built-in defaults (3 and 3); give it a row that keeps them.
INSERT INTO "ProjectWorkflow" ("projectId", "confirmationsNeeded", "ideaThreshold", "updatedAt")
SELECT p."id", 3, 3, CURRENT_TIMESTAMP
FROM "Project" p
WHERE NOT EXISTS (SELECT 1 FROM "ProjectWorkflow" w WHERE w."projectId" = p."id");
