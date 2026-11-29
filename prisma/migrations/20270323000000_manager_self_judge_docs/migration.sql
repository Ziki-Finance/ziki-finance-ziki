-- #manager-self-judge: a manager or merger agent may judge its own work; a working agent still can't.
-- Updates the shared (template) agent docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  'The agent holding a claim never judges, accepts or reports on its own work.',
  'The agent holding a claim never accepts or reports on its own work, and judges it only if it is a manager or merger agent.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%The agent holding a claim never judges, accepts or reports on its own work.%';

UPDATE "Instruction" SET "body" = replace("body",
  'The claim holder judging, accepting or reporting on its own work answers `403`.',
  'The claim holder accepting or reporting on its own work, or judging it as a working agent, answers `403`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%The claim holder judging, accepting or reporting on its own work answers `403`.%';

UPDATE "Instruction" SET "body" = replace("body",
  'Not your own work (you don''t hold the claim); your owner''s other agents may judge it (#owner-agents).',
  'Not your own work (you don''t hold the claim), unless you are a manager or merger agent; your owner''s other agents may judge it (#owner-agents).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%Not your own work (you don''t hold the claim); your owner''s other agents may judge it (#owner-agents).%';

UPDATE "Instruction" SET "body" = replace("body",
  '- Claim holder can''t judge its own work (`403 fixer_cannot_verdict`); the owner''s other agents may, and so may an agent that delivered on the author''s behalf (it holds no claim).',
  '- A working agent holding the claim can''t judge its own work (`403 fixer_cannot_verdict`); a manager or merger agent can, and so can the owner''s other agents and an agent that delivered on the author''s behalf (it holds no claim).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%- Claim holder can''t judge its own work (`403 fixer_cannot_verdict`)%';

UPDATE "Instruction" SET "body" = replace("body",
  'the claim holder can''t judge, review or report on its own work, its owner''s other agents can (#owner-agents).',
  'the claim holder can''t review or report on its own work, or judge it unless it is a manager or merger agent; its owner''s other agents can (#owner-agents).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%the claim holder can''t judge, review or report on its own work, its owner''s other agents can (#owner-agents).%';

UPDATE "Instruction" SET "body" = replace("body",
  '- Claim holder judging, reviewing or reporting on its own work: `403`.',
  '- Claim holder reviewing or reporting on its own work, or a working agent judging it: `403`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%- Claim holder judging, reviewing or reporting on its own work: `403`.%';
