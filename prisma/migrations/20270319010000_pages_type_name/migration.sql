-- The "Landing Pages" marketing task type is called "Pages" (#marketing-aspect-tabs). Only types still under the old
-- default name are renamed, and only where the organisation has no "Pages" type of its own already.
UPDATE "IssueType" t SET "name" = 'Pages', "updatedAt" = CURRENT_TIMESTAMP
WHERE t."track" = 'marketing' AND t."name" = 'Landing Pages'
  AND NOT EXISTS (SELECT 1 FROM "IssueType" o WHERE o."organisationId" = t."organisationId" AND o."track" = 'marketing' AND o."name" = 'Pages');
