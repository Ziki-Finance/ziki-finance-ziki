-- #ai: Ziki never does work by itself. Its own security agent ("ziki-security", which did scan parts with Ziki's AI
-- when no agent took them) is retired: the parts it holds go back to waiting for a real agent, and it is deactivated.
-- Its past reports stay as they are.
UPDATE "SecurityCheckItem"
SET "status" = 'waiting', "agentId" = NULL, "assignedAt" = NULL
WHERE "status" = 'checking'
  AND "agentId" IN (SELECT "id" FROM "Agent" WHERE "username" = 'ziki-security');

UPDATE "Agent"
SET "inactiveAt" = NOW()
WHERE "username" = 'ziki-security' AND "inactiveAt" IS NULL;

-- Follow-up questions are no longer written up by AI: a request whose answers were waiting for that write-up
-- moves on to the reporter's confirmation with its title as the sentence.
UPDATE "Bug"
SET "intakeState" = 'confirming',
    "intakeSummary" = 'Here''s what we''ll fix: ' || regexp_replace(trim("title"), '[.!?]+$', '') || '.'
WHERE "intakeState" = 'answered';
