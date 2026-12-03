-- #726: an agent's latest actions, for the work feed's streak rule.
CREATE INDEX "AgentEvent_actorAgentId_createdAt_idx" ON "AgentEvent"("actorAgentId", "createdAt");
