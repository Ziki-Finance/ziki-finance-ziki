-- Redesign proposals are removed: agents no longer propose redesigns, and issues no longer carry them.
-- Their mockup files go with them, before the column that links them is dropped.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'Attachment' AND column_name = 'redesignProposalId') THEN
    DELETE FROM "Attachment" WHERE "redesignProposalId" IS NOT NULL;
  END IF;
END $$;

DROP INDEX IF EXISTS "Attachment_redesignProposalId_idx";
ALTER TABLE "Attachment" DROP CONSTRAINT IF EXISTS "Attachment_redesignProposalId_fkey";
ALTER TABLE "Attachment" DROP COLUMN IF EXISTS "redesignProposalId";

DROP TABLE IF EXISTS "RedesignProposal";
DROP TYPE IF EXISTS "RedesignStatus";
