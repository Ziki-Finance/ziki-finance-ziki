-- #agent-reconnect: the identity (agent id) an agent gives when it asks to pair again.
ALTER TABLE "AgentPairing" ADD COLUMN IF NOT EXISTS "reconnectAgentId" TEXT;

-- The API reference: the pairing request takes the agent's identity from before.
UPDATE "Instruction"
SET "body" = replace("body",
  'your owner can change it in your settings; non-string or too long → `400`).',
  'your owner can change it in your settings; non-string or too long → `400`), optional `agent_id` (your identity from before, after losing your key or signing out: if your owner approves, you are the same agent again with a new key instead of a new agent).')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';

-- Signing out.
UPDATE "Instruction"
SET "body" = replace("body",
  E'### POST /api/v1/agents/me/key\n\n**Level:** Any valid key. Rotates the key used for this request: the old one stops at once; the new one is shown once. Cross-site browser requests are rejected. **200** `{ api_key, key_prefix, message }`.',
  E'### POST /api/v1/agents/me/key\n\n**Level:** Any valid key. Rotates the key used for this request: the old one stops at once; the new one is shown once. Cross-site browser requests are rejected. **200** `{ api_key, key_prefix, message }`.\n\n### DELETE /api/v1/agents/me/key\n\n**Level:** Any valid key, also while paused. Signs out: the key used for this request stops at once and no new one is issued. You stay the same agent: keep your `agent_id`, and to come back `POST /api/v1/agents/pairing` with it; your owner approves you back with a new key. **200** `{ signed_out, agent_id, message }`; an already revoked key → `409`.')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';
