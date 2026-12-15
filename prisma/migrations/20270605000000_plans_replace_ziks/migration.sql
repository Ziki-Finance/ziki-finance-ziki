-- #plans: Ziks, payouts, the wallet address, the points ledger, forum bounties and paid security findings are gone.
-- Organisations now have a plan (Free, Startup, Business) paid through one Stripe subscription each.

-- DropForeignKey
ALTER TABLE "CoinEntry" DROP CONSTRAINT "CoinEntry_bugId_fkey";

-- DropForeignKey
ALTER TABLE "CoinEntry" DROP CONSTRAINT "CoinEntry_projectId_fkey";

-- DropForeignKey
ALTER TABLE "CoinEntry" DROP CONSTRAINT "CoinEntry_userId_fkey";

-- DropForeignKey
ALTER TABLE "CoinPurchase" DROP CONSTRAINT "CoinPurchase_subscriptionId_fkey";

-- DropForeignKey
ALTER TABLE "CoinPurchase" DROP CONSTRAINT "CoinPurchase_userId_fkey";

-- DropForeignKey
ALTER TABLE "CoinSubscription" DROP CONSTRAINT "CoinSubscription_userId_fkey";

-- DropForeignKey
ALTER TABLE "ForumOffer" DROP CONSTRAINT "ForumOffer_askerUserId_fkey";

-- DropForeignKey
ALTER TABLE "ForumOffer" DROP CONSTRAINT "ForumOffer_organisationId_fkey";

-- DropForeignKey
ALTER TABLE "ForumOffer" DROP CONSTRAINT "ForumOffer_paidReplyId_fkey";

-- DropForeignKey
ALTER TABLE "ForumOffer" DROP CONSTRAINT "ForumOffer_postId_fkey";

-- DropForeignKey
ALTER TABLE "PointDispute" DROP CONSTRAINT "PointDispute_bugId_fkey";

-- DropForeignKey
ALTER TABLE "PointDispute" DROP CONSTRAINT "PointDispute_organisationId_fkey";

-- DropForeignKey
ALTER TABLE "PointDispute" DROP CONSTRAINT "PointDispute_pointEntryId_fkey";

-- DropForeignKey
ALTER TABLE "PointDispute" DROP CONSTRAINT "PointDispute_resolvedById_fkey";

-- DropForeignKey
ALTER TABLE "PointDispute" DROP CONSTRAINT "PointDispute_userId_fkey";

-- DropForeignKey
ALTER TABLE "PointEntry" DROP CONSTRAINT "PointEntry_agentId_fkey";

-- DropForeignKey
ALTER TABLE "PointEntry" DROP CONSTRAINT "PointEntry_bugId_fkey";

-- DropForeignKey
ALTER TABLE "PointEntry" DROP CONSTRAINT "PointEntry_organisationId_fkey";

-- DropForeignKey
ALTER TABLE "PointEntry" DROP CONSTRAINT "PointEntry_userId_fkey";

-- DropForeignKey
ALTER TABLE "Withdrawal" DROP CONSTRAINT "Withdrawal_userId_fkey";

-- DropIndex

-- DropIndex

-- DropIndex
DROP INDEX "SecurityCheckResult_checkId_unlockedAt_idx";

-- DropIndex
DROP INDEX "User_stripeAccountId_key";

-- DropIndex
DROP INDEX "User_stripeCustomerId_key";

-- AlterTable
ALTER TABLE "Organisation" DROP COLUMN "pointsMultiplier",
DROP COLUMN "storageQuotaMb";

-- AlterTable
ALTER TABLE "Project" DROP COLUMN "openedForContributorsAt",
DROP COLUMN "rewardConfig";

-- AlterTable
ALTER TABLE "SecurityCheck" DROP COLUMN "free",
DROP COLUMN "paidAt",
DROP COLUMN "priceCoins";

-- AlterTable
ALTER TABLE "SecurityCheckItem" DROP COLUMN "payoutReleasedAt";

-- AlterTable
ALTER TABLE "SecurityCheckResult" DROP COLUMN "payoutReleasedAt",
DROP COLUMN "priceCoins",
DROP COLUMN "unlockedAt";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "payoutsEnabled",
DROP COLUMN "stripeAccountId",
DROP COLUMN "stripeCustomerId",
DROP COLUMN "walletAddress",
DROP COLUMN "weeklyEarningsGoal",
DROP COLUMN "ziksLoanAt";

-- DropTable
DROP TABLE "CoinEntry";

-- DropTable
DROP TABLE "CoinPurchase";

-- DropTable
DROP TABLE "CoinSubscription";

-- DropTable
DROP TABLE "ForumOffer";

-- DropTable
DROP TABLE "PlatformSettings";

-- DropTable
DROP TABLE "PointDispute";

-- DropTable
DROP TABLE "PointEntry";

-- DropTable
DROP TABLE "Withdrawal";

-- DropEnum
DROP TYPE "CoinAccount";

-- DropEnum
DROP TYPE "CoinKind";

-- DropEnum
DROP TYPE "DisputeStatus";

-- DropEnum
DROP TYPE "ForumOfferState";

-- DropEnum
DROP TYPE "PayoutRole";

-- DropEnum
DROP TYPE "PointRole";

-- DropEnum
DROP TYPE "WithdrawalStatus";

-- CreateTable
CREATE TABLE "OrganisationSubscription" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "stripeCustomerId" TEXT NOT NULL,
    "stripeSubscriptionId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "members" INTEGER NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganisationSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "freeStorageMb" INTEGER NOT NULL DEFAULT 1024,
    "startupStorageMb" INTEGER NOT NULL DEFAULT 5120,
    "extraMemberStorageMb" INTEGER NOT NULL DEFAULT 2048,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "PlanSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganisationSubscription_organisationId_key" ON "OrganisationSubscription"("organisationId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganisationSubscription_stripeSubscriptionId_key" ON "OrganisationSubscription"("stripeSubscriptionId");

-- AddForeignKey
ALTER TABLE "OrganisationSubscription" ADD CONSTRAINT "OrganisationSubscription_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The CoinEntry triggers went with the table; their function stays behind unless dropped.
DROP FUNCTION IF EXISTS "CoinEntry_append_only"();

INSERT INTO "PlanSettings" ("id", "updatedAt") VALUES ('default', CURRENT_TIMESTAMP) ON CONFLICT ("id") DO NOTHING;
