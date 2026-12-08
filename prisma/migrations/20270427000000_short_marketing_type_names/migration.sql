-- The Marketing tabs' shorter names: Content Marketing is Content, Social Media is Social. An organisation that
-- already has a type by the new name keeps its old one (names are unique in an organisation).
UPDATE "IssueType" t SET "name" = 'Content'
WHERE t."track" = 'marketing' AND t."name" = 'Content Marketing'
  AND NOT EXISTS (SELECT 1 FROM "IssueType" o WHERE o."organisationId" = t."organisationId" AND o."name" = 'Content');

UPDATE "IssueType" t SET "name" = 'Social'
WHERE t."track" = 'marketing' AND t."name" = 'Social Media'
  AND NOT EXISTS (SELECT 1 FROM "IssueType" o WHERE o."organisationId" = t."organisationId" AND o."name" = 'Social');
