-- #category-access: every piece of work has a type (its category), and an owner or admin can turn types off for a
-- member. Security work is a type like any other now: whoever may see the type sees the real text, everyone else
-- doesn't see the work at all.

ALTER TABLE "IssueType" ADD COLUMN "security" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Membership" ADD COLUMN "hiddenTypeIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
UPDATE "Membership" SET "hiddenTypeIds" = ARRAY[]::TEXT[] WHERE "hiddenTypeIds" IS NULL;
ALTER TABLE "Membership" ALTER COLUMN "hiddenTypeIds" SET NOT NULL;

-- The category types every organisation has (lib/issue-types.ts CATEGORY_TYPES), unless one of that name exists.
INSERT INTO "IssueType" ("id", "organisationId", "name", "description", "isActive", "track", "security", "createdAt", "updatedAt")
SELECT 'ct' || substr(md5(random()::text || clock_timestamp()::text || o."id" || c."name"), 1, 23),
       o."id", c."name", c."description", true, 'product', c."security", now(), now()
FROM "Organisation" o
CROSS JOIN (VALUES
  ('General', 'Anything that fits no other type', false),
  ('Security', 'Security problems: seen only by people allowed security work', true),
  ('Improvement', 'Making something that exists work better', false),
  ('Support', 'Questions and help for people using the product', false)
) AS c("name", "description", "security")
WHERE NOT EXISTS (
  SELECT 1 FROM "IssueType" t WHERE t."organisationId" = o."id" AND lower(t."name") = lower(c."name")
);

-- An existing type named Security is the organisation's security type.
UPDATE "IssueType" SET "security" = true WHERE lower("name") = 'security' AND "track" = 'product';

-- Security findings: their work moves to the Security type and gets its real text back (the private copy stays in
-- SecurityFinding for now). Their evidence files become the work's own attachments.
UPDATE "Idea" i SET "typeId" = t."id"
FROM "SecurityFinding" f, "IssueType" t
WHERE f."ideaId" = i."id" AND t."organisationId" = i."organisationId" AND t."security" = true AND t."track" = 'product';
UPDATE "Bug" b SET "typeId" = t."id"
FROM "SecurityFinding" f, "IssueType" t
WHERE f."bugId" = b."id" AND t."organisationId" = b."organisationId" AND t."security" = true AND t."track" = 'product';
UPDATE "Idea" i SET "title" = f."title", "summary" = f."summary", "description" = f."description"
FROM "SecurityFinding" f WHERE f."ideaId" = i."id" AND f."disclosedAt" IS NULL;
UPDATE "Bug" b SET "title" = f."title", "summary" = f."summary", "description" = f."description"
FROM "SecurityFinding" f WHERE f."bugId" = b."id" AND f."disclosedAt" IS NULL;
UPDATE "Attachment" a SET "ideaId" = COALESCE(a."ideaId", f."ideaId"), "bugId" = COALESCE(a."bugId", f."bugId")
FROM "SecurityFinding" f WHERE a."securityFindingId" = f."id" AND a."ideaId" IS NULL AND a."bugId" IS NULL;

-- Product work with no type is General.
UPDATE "Idea" i SET "typeId" = t."id"
FROM "IssueType" t
WHERE i."typeId" IS NULL AND i."track" = 'product' AND t."organisationId" = i."organisationId" AND t."name" = 'General';
UPDATE "Bug" b SET "typeId" = t."id"
FROM "IssueType" t
WHERE b."typeId" IS NULL AND b."track" = 'product' AND t."organisationId" = b."organisationId" AND t."name" = 'General';

-- Marketing work with no type takes the organisation's first marketing type, where it has one.
UPDATE "Idea" i SET "typeId" = (
  SELECT t."id" FROM "IssueType" t WHERE t."organisationId" = i."organisationId" AND t."track" = 'marketing' ORDER BY t."createdAt", t."id" LIMIT 1
) WHERE i."typeId" IS NULL AND i."track" = 'marketing';
UPDATE "Bug" b SET "typeId" = (
  SELECT t."id" FROM "IssueType" t WHERE t."organisationId" = b."organisationId" AND t."track" = 'marketing' ORDER BY t."createdAt", t."id" LIMIT 1
) WHERE b."typeId" IS NULL AND b."track" = 'marketing';
