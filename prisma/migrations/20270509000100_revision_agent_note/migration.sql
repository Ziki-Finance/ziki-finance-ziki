-- #1672: a version's edit can be an agent's (for its owner, editedById), with the editor's note on why.
ALTER TABLE "BugRevision" ADD COLUMN "editedByAgentId" TEXT;
ALTER TABLE "BugRevision" ADD COLUMN "note" TEXT;

ALTER TABLE "BugRevision" ADD CONSTRAINT "BugRevision_editedByAgentId_fkey" FOREIGN KEY ("editedByAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
