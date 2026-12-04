-- Human approval kinds (#human-approval-gate), part 3: the yes/no flags and the project's old guidelines column go.
-- Part 2 moved what they held.

ALTER TABLE "Idea" DROP COLUMN IF EXISTS "requiresHumanApproval";
ALTER TABLE "Bug" DROP COLUMN IF EXISTS "requiresHumanApproval";
ALTER TABLE "Project" DROP COLUMN IF EXISTS "humanApprovalGuidelines";
