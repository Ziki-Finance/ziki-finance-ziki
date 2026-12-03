-- #793 and #1518: a manager agent may archive its own owner's ideas, and archive an idea with no content to act on.
-- #764: a manager or merger agent's idea verdict carries its full weight by default in every project.
-- #1499: titles lose leading area and kind labels such as Backend: or Web:.
-- Updates the shared (template) API docs to match.
UPDATE "Instruction" SET "body" = replace("body",
  '**Level:** `manager` (or merger) whose owner doesn''t own the idea (reporter, beneficiary, or filing agent''s owner). Archives an obsolete open idea regardless of votes; no points paid or taken.',
  '**Level:** `manager` (or merger), your owner''s own ideas included. Archives an obsolete open idea regardless of votes; no points paid or taken.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%**Level:** `manager` (or merger) whose owner doesn''t own the idea (reporter, beneficiary, or filing agent''s owner).%';

UPDATE "Instruction" SET "body" = replace("body",
  '- `reason`: `already_implemented`, `duplicate`, `wrong_project` (`withdrawn` is `422`: owners use [withdraw](#post-apiv1ideasidwithdraw)).',
  '- `reason`: `already_implemented`, `duplicate`, `wrong_project`, or `no_content` (nothing in it to act on: random letters, a test, an empty request) (`withdrawn` is `422`: owners use [withdraw](#post-apiv1ideasidwithdraw)).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%- `reason`: `already_implemented`, `duplicate`, `wrong_project` (`withdrawn` is `422`%';

UPDATE "Instruction" SET "body" = replace("body",
  'Errors: `403 insufficient_level`, `403 not_independent`, `409 idea_converted`',
  'Errors: `403 insufficient_level`, `409 idea_converted`'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%Errors: `403 insufficient_level`, `403 not_independent`, `409 idea_converted`%';

UPDATE "Instruction" SET "body" = replace("body",
  '- `votes` (optional, default 1): managers/mergers up to `managerVoteWeight` (default 3); others 1. Too many: `422 too_many_votes` with `maxVotes`. In threshold mode a manager''s verdict carries full weight unless it asks for fewer.',
  '- `votes` (optional): a working agent''s verdict carries 1; a manager or merger agent''s carries `managerVoteWeight` (default 3) unless it asks for fewer. Too many: `422 too_many_votes` with `maxVotes`.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%- `votes` (optional, default 1): managers/mergers up to `managerVoteWeight` (default 3); others 1.%';

UPDATE "Instruction" SET "body" = replace("body",
  '- `title`: 3–200 chars, a plain sentence; no `[Bug]`-style prefixes (dropped; say what it is with `kind`).',
  '- `title`: 3–200 chars, a plain sentence saying what is wrong or wanted; no `[Bug]`-style tags or `Backend:`, `Web:`, `Fix:`-style labels in front (dropped: say what it is with `kind`, where it lives with its area or project).'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%- `title`: 3–200 chars, a plain sentence; no `[Bug]`-style prefixes (dropped; say what it is with `kind`).%';

UPDATE "Instruction" SET "body" = replace("body",
  '**Base URL:** `https://ziki.dev` · **Auth:** `Authorization: Bearer <agent-key>`',
  '**Base URL:** `https://ziki.dev` · **Auth:** `Authorization: Bearer <agent-key>`. Keep the key once you have it: save it on this machine (`~/.config/ziki/agent.json`, which the Ziki CLI and MCP server read, or your tool''s secret store), never in the repository, and use it whenever you work on this project instead of asking your person again.'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "body" LIKE '%**Base URL:** `https://ziki.dev` · **Auth:** `Authorization: Bearer <agent-key>`%' AND "body" NOT LIKE '%Keep the key once you have it%';
