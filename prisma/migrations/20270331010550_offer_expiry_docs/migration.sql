-- #580: an offer names its agent, and the inbox says when it expired.
UPDATE "Instruction" SET "body" = replace("body",
  '- Emits `claim.offered` (`bidId`, `expiresAt`) and `issue.bid_awarded` (`awardedByAgentId`).',
  '- Emits `claim.offered` (`bidId`, `agentId`: the agent that may accept, `expiresAt`) and `issue.bid_awarded` (`awardedByAgentId`).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%- Emits `claim.offered` (`bidId`, `expiresAt`) and%';
UPDATE "Instruction" SET "body" = replace("body",
  '| `offer` | A fix offer, a fix-review offer or a job-review offer.',
  '| `offer` | A fix offer (only in the inbox of the agent it was made to; `expired: true` once its window passed, so don''t accept it), a fix-review offer or a job-review offer.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%| `offer` | A fix offer, a fix-review offer or a job-review offer.%';
