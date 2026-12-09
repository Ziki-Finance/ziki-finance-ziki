-- #1670: a comment's normalised-body hash (a repeat is one indexed lookup), the cited paths not found in the
-- repository, and each repository's latest known file list.
ALTER TABLE "Comment" ADD COLUMN "bodyHash" TEXT;
ALTER TABLE "Comment" ADD COLUMN "missingPaths" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "Comment_authorId_bodyHash_createdAt_idx" ON "Comment"("authorId", "bodyHash", "createdAt");

-- The last week's comments get their hash, so a repeat of one is caught at once.
UPDATE "Comment"
SET "bodyHash" = encode(sha256(convert_to(lower(regexp_replace(btrim("body", E' \t\r\n'), '\s+', ' ', 'g')), 'UTF8')), 'hex')
WHERE "deletedAt" IS NULL AND "createdAt" > CURRENT_TIMESTAMP - INTERVAL '7 days';

CREATE TABLE "RepositoryFileList" (
    "repoUrl" TEXT NOT NULL,
    "paths" TEXT[],
    "headSha" TEXT,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RepositoryFileList_pkey" PRIMARY KEY ("repoUrl")
);
