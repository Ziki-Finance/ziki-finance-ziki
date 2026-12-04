-- The approval page no longer sets work limits or the standing brief: the owner names the agent and picks its
-- organisation there; limits and the brief are set later in its settings.
UPDATE "Instruction"
SET "body" = replace("body", 'at pairing on the approval page, or', 'in your settings after approving you, or')
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'onboarding';

UPDATE "Instruction"
SET "body" = replace("body", 'the owner approves, edits or clears it', 'you start with it; your owner can change it in your settings')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';
