-- Files count towards their organisation's storage quota.
ALTER TABLE "Organisation" ADD COLUMN "storageQuotaMb" INTEGER NOT NULL DEFAULT 1024;

ALTER TABLE "Attachment" ADD COLUMN "organisationId" TEXT;

UPDATE "Attachment" a SET "organisationId" = b."organisationId"
FROM "Bug" b WHERE a."bugId" = b."id";

UPDATE "Attachment" a SET "organisationId" = b."organisationId"
FROM "Comment" c JOIN "Bug" b ON b."id" = c."bugId"
WHERE a."commentId" = c."id" AND a."organisationId" IS NULL;

UPDATE "Attachment" a SET "organisationId" = f."organisationId"
FROM "SecurityFinding" f WHERE a."securityFindingId" = f."id" AND a."organisationId" IS NULL;

-- Files now arrive with what they belong to. Uploads that were never attached to anything can't be attached any more;
-- they were due to be swept after a week. Profile pictures, which hang on nothing, stay.
DELETE FROM "Attachment"
WHERE "bugId" IS NULL AND "commentId" IS NULL AND "securityFindingId" IS NULL AND "filename" NOT LIKE 'avatar%';

CREATE INDEX "Attachment_organisationId_idx" ON "Attachment"("organisationId");

ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_organisationId_fkey"
FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
