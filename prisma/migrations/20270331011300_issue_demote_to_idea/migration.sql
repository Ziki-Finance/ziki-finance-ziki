-- #801: an issue demoted back to its idea.
ALTER TABLE "Bug" ADD COLUMN "demotedToIdeaId" TEXT;
ALTER TABLE "Bug" ADD CONSTRAINT "Bug_demotedToIdeaId_fkey" FOREIGN KEY ("demotedToIdeaId") REFERENCES "Idea"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Idea" ADD COLUMN "demotedAt" TIMESTAMP(3);
ALTER TABLE "Idea" ADD COLUMN "demotedByAgentId" TEXT;
ALTER TABLE "Idea" ADD COLUMN "demoteSummary" TEXT;
ALTER TABLE "Idea" ADD COLUMN "demoteDescription" TEXT;
