-- Additive repair for migrations that signed-in pages now query:
-- 20261022000000_redesign_mockups_and_choice (preview columns),
-- 20261022150000_default_project_agent_key.
-- migrate deploy can stop on an earlier failure. No drops.

ALTER TABLE "RedesignProposal" ADD COLUMN IF NOT EXISTS "previewUrl" TEXT;
ALTER TABLE "Attachment" ADD COLUMN IF NOT EXISTS "redesignProposalId" TEXT;
CREATE INDEX IF NOT EXISTS "Attachment_redesignProposalId_idx" ON "Attachment"("redesignProposalId");

DO $$ BEGIN
  ALTER TABLE "Attachment"
    ADD CONSTRAINT "Attachment_redesignProposalId_fkey"
    FOREIGN KEY ("redesignProposalId") REFERENCES "RedesignProposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Agent" ADD COLUMN IF NOT EXISTS "defaultProjectId" TEXT;
ALTER TABLE "AgentApiKey" ADD COLUMN IF NOT EXISTS "sealedKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Agent_ownerUserId_defaultProjectId_key" ON "Agent"("ownerUserId", "defaultProjectId");

DO $$ BEGIN
  ALTER TABLE "Agent"
    ADD CONSTRAINT "Agent_defaultProjectId_fkey"
    FOREIGN KEY ("defaultProjectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TYPE "AgentLevel" ADD VALUE IF NOT EXISTS 'admin_merger';

