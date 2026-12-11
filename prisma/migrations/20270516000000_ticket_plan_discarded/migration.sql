-- AlterTable
ALTER TABLE "TicketPlan" ADD COLUMN     "discardedAt" TIMESTAMP(3),
ADD COLUMN     "discardedById" TEXT;

-- AddForeignKey
ALTER TABLE "TicketPlan" ADD CONSTRAINT "TicketPlan_discardedById_fkey" FOREIGN KEY ("discardedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
