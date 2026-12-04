-- #agent-reconnect: the agent id is an identity, not a secret; only the key must be kept secret.
UPDATE "Instruction"
SET "body" = replace("body",
  'optional `agent_id` (your identity from before, after losing your key or signing out: if your owner approves, you are the same agent again with a new key instead of a new agent).',
  'optional `agent_id` (your identity from before, after losing your key or signing out: if your owner approves, you are the same agent again with a new key instead of a new agent). Your `agent_id` is not secret: save it anywhere convenient. Your key is your password: keep it only where nobody else can read it, never in a repository, log or chat.')
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';
