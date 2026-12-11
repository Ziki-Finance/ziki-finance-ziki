-- #1713: plan comments are edit suggestions, and agents may leave them.
ALTER TABLE "TicketPlanComment" RENAME TO "TicketPlanSuggestion";
ALTER TABLE "TicketPlanSuggestion" RENAME CONSTRAINT "TicketPlanComment_pkey" TO "TicketPlanSuggestion_pkey";
ALTER TABLE "TicketPlanSuggestion" RENAME CONSTRAINT "TicketPlanComment_planId_fkey" TO "TicketPlanSuggestion_planId_fkey";
ALTER TABLE "TicketPlanSuggestion" RENAME CONSTRAINT "TicketPlanComment_authorId_fkey" TO "TicketPlanSuggestion_authorId_fkey";
ALTER TABLE "TicketPlanSuggestion" RENAME CONSTRAINT "TicketPlanComment_foldedById_fkey" TO "TicketPlanSuggestion_foldedById_fkey";
ALTER INDEX "TicketPlanComment_planId_createdAt_idx" RENAME TO "TicketPlanSuggestion_planId_createdAt_idx";

ALTER TABLE "TicketPlanSuggestion" ADD COLUMN "agentId" TEXT;
ALTER TABLE "TicketPlanSuggestion" ADD CONSTRAINT "TicketPlanSuggestion_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
