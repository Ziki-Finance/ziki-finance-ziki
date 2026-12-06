-- Workflow gates (#workflow-gates): an organisation sets how many confirmations a new issue needs in its projects, and
-- a project may set its own. A project's null follows the organisation's; the organisation's null is the built-in
-- default (no gate: new issues start Open). Zero turns the gate off. The human approvals count already works this way
-- (#human-approval-gate), and idea review replaced the idea vote (#jev-review): neither is touched here.

ALTER TABLE "Organisation"
  ADD COLUMN "defaultConfirmationsNeeded" INTEGER CHECK ("defaultConfirmationsNeeded" BETWEEN 0 AND 5);

-- A project's confirmations become optional: a new project (a row created with no value) follows its organisation's.
ALTER TABLE "ProjectWorkflow"
  ALTER COLUMN "confirmationsNeeded" DROP NOT NULL,
  ALTER COLUMN "confirmationsNeeded" DROP DEFAULT;

-- Zero now means "off". NOT VALID: the bound holds for every write from now on without failing the deploy on a value
-- written before (the app has always kept it in range).
ALTER TABLE "ProjectWorkflow" DROP CONSTRAINT "ProjectWorkflow_confirmationsNeeded_check";
ALTER TABLE "ProjectWorkflow"
  ADD CONSTRAINT "ProjectWorkflow_confirmationsNeeded_check" CHECK ("confirmationsNeeded" BETWEEN 0 AND 5) NOT VALID;

-- Existing projects keep the confirmations they have: their rows already hold their own value. A project with no row
-- used the old built-in default (3); give it a row that keeps it.
INSERT INTO "ProjectWorkflow" ("projectId", "confirmationsNeeded", "updatedAt")
SELECT p."id", 3, CURRENT_TIMESTAMP
FROM "Project" p
WHERE NOT EXISTS (SELECT 1 FROM "ProjectWorkflow" w WHERE w."projectId" = p."id");
