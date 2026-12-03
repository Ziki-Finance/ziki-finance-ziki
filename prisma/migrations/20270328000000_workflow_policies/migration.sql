ALTER TABLE "Organisation"
  ADD COLUMN "defaultIdeaVoteThreshold" INTEGER CHECK ("defaultIdeaVoteThreshold" BETWEEN 0 AND 100),
  ADD COLUMN "defaultIssueConfirmations" INTEGER CHECK ("defaultIssueConfirmations" BETWEEN 0 AND 5),
  ADD COLUMN "defaultIdeaApprovals" INTEGER CHECK ("defaultIdeaApprovals" BETWEEN 0 AND 10),
  ADD COLUMN "defaultChangeApprovals" INTEGER CHECK ("defaultChangeApprovals" BETWEEN 0 AND 10),
  ADD COLUMN "defaultHumanApprovalGuidelines" TEXT;

ALTER TABLE "Project"
  ADD COLUMN "usesWorkflowPolicy" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "ideaVoteThresholdOverride" INTEGER CHECK ("ideaVoteThresholdOverride" BETWEEN 0 AND 100),
  ADD COLUMN "issueConfirmationsOverride" INTEGER CHECK ("issueConfirmationsOverride" BETWEEN 0 AND 5),
  ADD COLUMN "ideaApprovalsOverride" INTEGER CHECK ("ideaApprovalsOverride" BETWEEN 0 AND 10),
  ADD COLUMN "changeApprovalsOverride" INTEGER CHECK ("changeApprovalsOverride" BETWEEN 0 AND 10);
