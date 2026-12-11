-- AlterTable
ALTER TABLE "TicketPlan" ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shareToken" TEXT;

-- Plans already made get their own random link.
UPDATE "TicketPlan" SET "shareToken" = gen_random_uuid()::text WHERE "shareToken" IS NULL;
ALTER TABLE "TicketPlan" ALTER COLUMN "shareToken" SET NOT NULL;

-- CreateTable
CREATE TABLE "TicketPlanComment" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "authorId" TEXT,
    "guestName" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "foldedAt" TIMESTAMP(3),
    "foldedById" TEXT,

    CONSTRAINT "TicketPlanComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TicketPlanComment_planId_createdAt_idx" ON "TicketPlanComment"("planId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TicketPlan_shareToken_key" ON "TicketPlan"("shareToken");

-- AddForeignKey
ALTER TABLE "TicketPlanComment" ADD CONSTRAINT "TicketPlanComment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TicketPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanComment" ADD CONSTRAINT "TicketPlanComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanComment" ADD CONSTRAINT "TicketPlanComment_foldedById_fkey" FOREIGN KEY ("foldedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
