-- #789: one deployment report for every issue it contains.
UPDATE "Instruction" SET "body" = replace("body",
  E'### POST /api/v1/issues/{id}/deployment\n',
  E'### POST /api/v1/projects/{id}/deployments\n\n**Level:** `working`. One deployment, every issue it contains: `{ environment, note, issues }`, where `issues` names up to 100 issues (numbers or ids) the deployed commit contains, as you checked them (Ziki doesn''t read GitHub). Each gets the report [a single call](#post-apiv1issuesiddeployment) would give it. **200:** `{ environment, reported: [...], skipped: [{ issue, error, message }] }`; an issue that isn''t Live is skipped with its reason. MCP: `ziki_report_deployments`.\n\n---\n\n### POST /api/v1/issues/{id}/deployment\n'), "updatedAt" = NOW()
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "body" LIKE E'%### POST /api/v1/issues/{id}/deployment\n%';
