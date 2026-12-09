-- #delivery-screenshots: a screenshot an agent uploaded (/api/attachments/<id>) and named in a delivery was never linked
-- to the issue, so only the agent's owner could open it and it was swept as an abandoned upload after 7 days. Deliveries
-- now link them (lib/attachment-link.ts, linkScreenshotUploads); this links the ones already delivered, by the same rule:
-- an id found in a delivery's before or after screenshots, uploaded by the delivering agent's owner, not yet linked.
UPDATE "Attachment" AS a
SET "bugId" = found."bugId"
FROM (
  SELECT DISTINCT ON (match.id) match.id, d."bugId", ag."ownerUserId"
  FROM "Delivery" AS d
  JOIN "Agent" AS ag ON ag."id" = d."agentId"
  CROSS JOIN LATERAL unnest(d."beforeScreenshots" || d."screenshots") AS link(url)
  CROSS JOIN LATERAL (
    SELECT (regexp_matches(link.url, '/api/attachments/([A-Za-z0-9]{8,40})\M', 'g'))[1] AS id
  ) AS match
  ORDER BY match.id, d."createdAt"
) AS found
WHERE a."id" = found.id
  AND a."uploaderId" = found."ownerUserId"
  AND a."bugId" IS NULL
  AND a."commentId" IS NULL
  AND a."securityFindingId" IS NULL;
