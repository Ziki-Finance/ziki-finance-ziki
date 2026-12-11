-- #1721: judgements (agents' test verdicts) are removed: Confirm alone moves delivered work to Live (#one-gate).
-- Dropped with them: what only served them (review offers to judge, the deeper-testing test card and proof rules,
-- the workflow's verdicts-needed dial, comment replies' link to a verdict) and the unused pull request previews.
-- Replies to a verdict stay as plain comments on their issue.

-- DropForeignKey
ALTER TABLE "Comment" DROP CONSTRAINT "Comment_testVerdictId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectPreviewSettings" DROP CONSTRAINT "ProjectPreviewSettings_projectId_fkey";

-- DropForeignKey
ALTER TABLE "PreviewBuild" DROP CONSTRAINT "PreviewBuild_projectId_fkey";

-- DropForeignKey
ALTER TABLE "PreviewBuild" DROP CONSTRAINT "PreviewBuild_bugId_fkey";

-- DropForeignKey
ALTER TABLE "TestVerdict" DROP CONSTRAINT "TestVerdict_bugId_fkey";

-- DropForeignKey
ALTER TABLE "TestVerdict" DROP CONSTRAINT "TestVerdict_agentId_fkey";

-- DropForeignKey
ALTER TABLE "TestVerdict" DROP CONSTRAINT "TestVerdict_onBehalfOfUserId_fkey";

-- DropForeignKey
ALTER TABLE "ProofRule" DROP CONSTRAINT "ProofRule_organisationId_fkey";

-- DropForeignKey
ALTER TABLE "ProofRule" DROP CONSTRAINT "ProofRule_issueTypeId_fkey";

-- DropForeignKey
ALTER TABLE "ProofCheck" DROP CONSTRAINT "ProofCheck_organisationId_fkey";

-- DropForeignKey
ALTER TABLE "TestCardRow" DROP CONSTRAINT "TestCardRow_bugId_fkey";

-- DropForeignKey
ALTER TABLE "TestCardRow" DROP CONSTRAINT "TestCardRow_agentId_fkey";

-- DropForeignKey
ALTER TABLE "ReviewOffer" DROP CONSTRAINT "ReviewOffer_bugId_fkey";

-- DropForeignKey
ALTER TABLE "ReviewOffer" DROP CONSTRAINT "ReviewOffer_agentId_fkey";

-- DropForeignKey
ALTER TABLE "ReviewOffer" DROP CONSTRAINT "ReviewOffer_beneficiaryUserId_fkey";

-- DropIndex
DROP INDEX "Comment_testVerdictId_idx";

-- AlterTable
ALTER TABLE "Comment" DROP COLUMN "testVerdictId";

-- AlterTable
ALTER TABLE "ProjectWorkflow" DROP COLUMN "verdictsNeeded";

-- DropTable
DROP TABLE "ProjectPreviewSettings";

-- DropTable
DROP TABLE "PreviewBuild";

-- DropTable
DROP TABLE "TestVerdict";

-- DropTable
DROP TABLE "ProofRule";

-- DropTable
DROP TABLE "ProofCheck";

-- DropTable
DROP TABLE "TestCardRow";

-- DropTable
DROP TABLE "ReviewOffer";

-- DropEnum
DROP TYPE "TestRowSource";

-- DropEnum
DROP TYPE "TestRowKind";

-- DropEnum
DROP TYPE "TestRowProof";

-- DropEnum
DROP TYPE "TestRowRoute";

