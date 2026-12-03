-- #792: a test verdict keeps the class its agent had when it judged, as confirmations do, so changing an agent's
-- class later doesn't re-weigh judgements it already gave.
ALTER TABLE "TestVerdict" ADD COLUMN "weightClass" TEXT NOT NULL DEFAULT 'working';

-- Existing verdicts keep the weight they count with today: the agent's current class in the issue's organisation
-- (lib/agents/active-in.ts levelIn over active activations; manager or merger counts as manager).
UPDATE "TestVerdict" tv
SET "weightClass" = 'manager'
FROM "Bug" b, "AgentActivation" a
WHERE b."id" = tv."bugId"
  AND a."agentId" = tv."agentId"
  AND a."organisationId" = b."organisationId"
  AND a."deactivatedAt" IS NULL
  AND a."level" IN ('manager', 'merger');
