-- Human approval kinds (#human-approval-gate), part 1: the kinds, and the columns that take them. An idea or issue needs
-- human approval of one kind (a design change, a new feature, other) instead of a yes/no; every idea verdict records the
-- giver's judgement; the rules come from the defaults, the organisation and the project; and the number of approvals is
-- set on the organisation, with the project's own count optional. Part 2 moves the data; part 3 drops the old columns.

DO $$ BEGIN
  CREATE TYPE "HumanApprovalKind" AS ENUM ('design_change', 'new_feature', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Idea" ADD COLUMN IF NOT EXISTS "humanApprovalKind" "HumanApprovalKind";
ALTER TABLE "Bug" ADD COLUMN IF NOT EXISTS "humanApprovalKind" "HumanApprovalKind";

ALTER TABLE "IdeaVerdict" ADD COLUMN IF NOT EXISTS "humanApproval" "HumanApprovalKind";
ALTER TABLE "IdeaVerdict" ADD COLUMN IF NOT EXISTS "humanApprovalReason" TEXT;

ALTER TABLE "Organisation" ADD COLUMN IF NOT EXISTS "humanApprovalRules" TEXT;
ALTER TABLE "Organisation" ADD COLUMN IF NOT EXISTS "humanApprovalsNeeded" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "humanApprovalRules" TEXT;

-- Null now means "the organisation's count".
ALTER TABLE "ProjectWorkflow" ALTER COLUMN "humanApprovalsNeeded" DROP NOT NULL;
ALTER TABLE "ProjectWorkflow" ALTER COLUMN "humanApprovalsNeeded" DROP DEFAULT;
