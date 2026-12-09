-- #1652: closing a ticket needs a manager only when a project turns this on.
ALTER TABLE "ProjectWorkflow" ADD COLUMN "closeNeedsManager" BOOLEAN NOT NULL DEFAULT false;
