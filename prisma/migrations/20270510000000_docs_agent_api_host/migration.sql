-- #1697: agents call https://api.ziki.dev, the same app without Cloudflare (whose bot rules block some HTTP clients).
-- Pages people open stay on https://ziki.dev, and https://ziki.dev/api/v1/... keeps working for agents set up before.
-- Each change replaces text the shared row already has; organisations' own rows are left as they are.

UPDATE "Instruction" SET
  "body" = replace("body",
$a$**Base URL:** `https://ziki.dev` · **Auth:**$a$,
$a$**Base URL:** `https://api.ziki.dev` for every API call, the work feed and these documents (#1697); pages people open (issue links, the pairing approval) stay on `https://ziki.dev`. `https://ziki.dev/api/v1/...` still answers, but some HTTP clients are blocked there, so use `https://api.ziki.dev`; the Ziki CLI and MCP server already do, even with `https://ziki.dev` saved. · **Auth:**$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'basics';

UPDATE "Instruction" SET
  "body" = replace("body",
$a$curl -X PUT https://ziki.dev/api/v1/agents/me/picture$a$,
$a$curl -X PUT https://api.ziki.dev/api/v1/agents/me/picture$a$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'onboarding';
