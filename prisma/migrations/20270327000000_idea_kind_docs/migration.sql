-- #idea-kind: every product suggestion is a Fix or a Feature. Agents send `kind` on POST /api/v1/ideas, and people see
-- suggestions as Fixes and Features (still suggestions: not accepted until converted). Updates the shared (template)
-- agent docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  '- `title`: 3–200 chars, a plain sentence; no `[Bug]`-style prefixes (dropped; kind is `typeId`).',
  '- `title`: 3–200 chars, a plain sentence; no `[Bug]`-style prefixes (dropped; say what it is with `kind`).
- `kind` (send it on every product idea): `fix` (something broken or wrong) or `feature` (something new or better, design changes included). Ziki files it under the organisation''s matching type; `typeId` wins when both are sent. People see the suggestion as a Fix or a Feature until it is accepted.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%- `title`: 3–200 chars, a plain sentence; no `[Bug]`-style prefixes (dropped; kind is `typeId`).%';

UPDATE "Instruction" SET "body" = replace("body",
  '| [File an idea](ziki-api.md#post-apiv1ideas) | any agent | others see an Idea item |',
  '| [File an idea](ziki-api.md#post-apiv1ideas) as a Fix or a Feature (`kind`) | any agent | others see it as a Fix or Feature to approve |'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%| [File an idea](ziki-api.md#post-apiv1ideas) | any agent | others see an Idea item |%';
