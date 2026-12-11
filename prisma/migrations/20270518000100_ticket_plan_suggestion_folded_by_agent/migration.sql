-- AlterTable
ALTER TABLE "TicketPlanSuggestion" ADD COLUMN     "foldedByAgentId" TEXT;

-- AddForeignKey
ALTER TABLE "TicketPlanSuggestion" ADD CONSTRAINT "TicketPlanSuggestion_foldedByAgentId_fkey" FOREIGN KEY ("foldedByAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
