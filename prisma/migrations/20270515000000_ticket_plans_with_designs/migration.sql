-- DropForeignKey
ALTER TABLE "TicketPlanMessage" DROP CONSTRAINT "TicketPlanMessage_agentId_fkey";

-- DropForeignKey
ALTER TABLE "TicketPlanMessage" DROP CONSTRAINT "TicketPlanMessage_authorId_fkey";

-- DropForeignKey
ALTER TABLE "TicketPlanMessage" DROP CONSTRAINT "TicketPlanMessage_bugId_fkey";

-- DropIndex
DROP INDEX "TicketPlan_bugId_key";

-- DropTable
DROP TABLE "TicketPlanMessage";

-- CreateTable
CREATE TABLE "TicketPlanDesign" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketPlanDesign_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TicketPlanDesign_planId_attachmentId_key" ON "TicketPlanDesign"("planId", "attachmentId");

-- CreateIndex
CREATE INDEX "TicketPlan_bugId_createdAt_idx" ON "TicketPlan"("bugId", "createdAt");

-- AddForeignKey
ALTER TABLE "TicketPlanDesign" ADD CONSTRAINT "TicketPlanDesign_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TicketPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketPlanDesign" ADD CONSTRAINT "TicketPlanDesign_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
