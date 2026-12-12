ALTER TABLE "TicketPlanSuggestion"
  ADD COLUMN "designRequestVersion" INTEGER,
  ADD COLUMN "designReplyVersion" INTEGER,
  ADD CONSTRAINT "TicketPlanSuggestion_reply_after_request"
    CHECK ("designReplyVersion" IS NULL OR
      ("designRequestVersion" IS NOT NULL AND "designReplyVersion" > "designRequestVersion"));

-- Before version links were recorded, a change request wrote its note to both
-- the reviewed version and the discussion. Only link unambiguous human notes
-- made during that version, leaving ordinary comments untouched.
WITH candidates AS (
  SELECT s.id, v."planId", v.number, count(*) OVER (PARTITION BY v.id) AS matches
  FROM "TicketPlanVersion" v
  JOIN "TicketPlanSuggestion" s ON s."planId" = v."planId" AND s.body = v."designChanges"
  WHERE s."designId" IS NULL AND s."agentId" IS NULL AND s."authorId" IS NOT NULL
    AND s."createdAt" >= v."createdAt"
    AND NOT EXISTS (
      SELECT 1 FROM "TicketPlanVersion" newer
      WHERE newer."planId" = v."planId" AND newer.number > v.number
        AND newer."createdAt" < s."createdAt"
    )
)
UPDATE "TicketPlanSuggestion" s
SET "designRequestVersion" = c.number,
    "designReplyVersion" = (
      SELECT min(r.number) FROM "TicketPlanVersion" r
      WHERE r."planId" = c."planId" AND r.number > c.number AND r.resubmitted
        AND r."designChanges" IS NULL
    )
FROM candidates c
WHERE c.id = s.id AND c.matches = 1;
