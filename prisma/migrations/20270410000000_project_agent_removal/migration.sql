-- #agent-removal: an agent removed from one project by an organisation admin.
CREATE TABLE IF NOT EXISTS "ProjectAgentRemoval" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "removedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProjectAgentRemoval_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProjectAgentRemoval_projectId_agentId_key" ON "ProjectAgentRemoval"("projectId", "agentId");
CREATE INDEX IF NOT EXISTS "ProjectAgentRemoval_agentId_idx" ON "ProjectAgentRemoval"("agentId");

ALTER TABLE "ProjectAgentRemoval" ADD CONSTRAINT "ProjectAgentRemoval_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectAgentRemoval" ADD CONSTRAINT "ProjectAgentRemoval_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
