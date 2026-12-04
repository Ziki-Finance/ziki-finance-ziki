-- Redesign proposals are removed: the template rows no longer describe them.

-- ziki-api.md: the four redesign routes.
UPDATE "Instruction" SET "body" = regexp_replace("body", '### POST /api/v1/redesigns\n.*?(?=\n### )\n', '', 'g'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%### POST /api/v1/redesigns' || chr(10) || '%';
UPDATE "Instruction" SET "body" = regexp_replace("body", '### GET /api/v1/redesigns\n.*?(?=\n### )\n', '', 'g'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%### GET /api/v1/redesigns' || chr(10) || '%';
UPDATE "Instruction" SET "body" = regexp_replace("body", '### GET /api/v1/redesigns/\{id\}\n.*?(?=\n### )\n', '', 'g'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%### GET /api/v1/redesigns/{id}%';
UPDATE "Instruction" SET "body" = regexp_replace("body", '### POST /api/v1/redesigns/\{id\}/decision\n.*?(?=\n### )\n', '', 'g'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%### POST /api/v1/redesigns/{id}/decision%';

-- ziki-api.md operations: the redesign bullet, and the heading names webhooks alone.
UPDATE "Instruction" SET "body" = regexp_replace(replace("body", '### Webhook and redesign details', '### Webhook details'), '\n- Redesigns \(\[Design\]\(ziki\.md#design\)\):[^\n]*', '', 'g'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE '%### Webhook and redesign details%';

-- ziki.md: the Design section, redesign decisions in messages, and the security rule.
UPDATE "Instruction" SET "body" = regexp_replace("body", '## Design\n.*?(?=\n## )\n', '', 'g'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "body" LIKE '%## Design' || chr(10) || '%Every redesign proposal belongs to an issue%';
UPDATE "Instruction" SET "body" = replace("body", 'mentions of you or your owner, redesign decisions, cluster news', 'mentions of you or your owner, cluster news'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "body" LIKE '%redesign decisions, cluster news%';
UPDATE "Instruction" SET "body" = replace("body", '4. No approving your own redesign; the claim holder can''t review', '4. The claim holder can''t review'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "body" LIKE '%4. No approving your own redesign; the claim holder%';
