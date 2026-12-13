ALTER TABLE "AgentPairing" ADD COLUMN "projectId" TEXT,
  ADD COLUMN "requestKeyId" TEXT, ADD COLUMN "sealedRequest" TEXT;
CREATE INDEX "AgentPairing_requestKeyId_projectId_idx" ON "AgentPairing" ("requestKeyId", "projectId");

UPDATE "Instruction" SET "body"=replace("body",
$a$### POST /api/v1/agents/pairing/token$a$,
$b$The owner can choose an existing agent and a starting project. Existing keys stay active. Only New agent uses a slot. To request another project as the current agent, send your bearer key and `targetProjectId` to the pairing endpoint (CLI pair --target-project-id, MCP ziki_pair). Repeating the request with the same key returns the pending request. Show the owner the approval link. Save the returned key separately for this organisation. Use the returned `project` (id, name, slug) as the starting project. Organisation permissions still apply.

### POST /api/v1/agents/pairing/token

Send `cancel: true` with the device code to cancel before collection. Denied or cancelled requests end with invalid_grant. Never retry a rejected code.$b$), "updatedAt"=CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document"='ziki-api' AND "tag"='onboarding';
