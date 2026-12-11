-- #1708: the human-approval gate is gone. Jev alone decides which new tickets need a person, and says why
-- (`jevResult.category`). Removed: the gate's table, its kind on tickets, and the organisation's and project's approval
-- rules and counts.

-- Tickets the gate holds in Feedback that Jev never judged move into Jev's review, with the gate's kind as the
-- reason, so they show on Human Review like any other held ticket and people approve them there.
UPDATE "Bug" b SET
  "jevEvaluatedAt" = CURRENT_TIMESTAMP,
  "reviewApprovalsNeeded" = COALESCE(b."reviewApprovalsNeeded",
    CASE WHEN b."substatus" = 'needs_escalated_review' THEN o."escalatedReviewApprovalsNeeded" ELSE o."reviewApprovalsNeeded" END),
  "jevResult" = jsonb_build_object(
    'model', 'none', 'outcome', CASE WHEN b."substatus" = 'needs_escalated_review' THEN 'escalated_review' ELSE 'human_review' END,
    'choice', NULL, 'probabilities', '{}'::jsonb, 'confidence', NULL, 'reason', NULL,
    'inputTokens', 0, 'outputTokens', 0, 'costMicroUsd', 0, 'reportedCostUsd', NULL, 'called', false,
    'category', b."humanApprovalKind"::text)
FROM "Organisation" o
WHERE o."id" = b."organisationId"
  AND b."status" = 'feedback' AND b."isDeleted" = false
  AND b."humanApprovalKind" IS NOT NULL AND b."jevEvaluatedAt" IS NULL;

-- Held tickets Jev already judged keep the gate's kind as their reason when Jev gave none.
UPDATE "Bug" SET "jevResult" = "jevResult" || jsonb_build_object('category', "humanApprovalKind"::text)
WHERE "status" = 'feedback' AND "humanApprovalKind" IS NOT NULL AND "jevResult" IS NOT NULL
  AND jsonb_typeof("jevResult") = 'object' AND NOT ("jevResult" ? 'category');

ALTER TABLE "HumanApproval" DROP CONSTRAINT "HumanApproval_bugId_fkey";
ALTER TABLE "HumanApproval" DROP CONSTRAINT "HumanApproval_userId_fkey";
DROP TABLE "HumanApproval";

ALTER TABLE "Bug" DROP COLUMN "humanApprovalKind", DROP COLUMN "humanApprovalReason";
ALTER TABLE "Organisation" DROP COLUMN "humanApprovalRules", DROP COLUMN "humanApprovalsNeeded";
ALTER TABLE "Project" DROP COLUMN "humanApprovalRules";
ALTER TABLE "ProjectWorkflow" DROP COLUMN "humanApprovalsNeeded";

DROP TYPE "HumanApprovalDecision";
DROP TYPE "HumanApprovalKind";
