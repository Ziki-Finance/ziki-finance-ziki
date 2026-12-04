-- #853: re-checks of open issues after related code changed.
CREATE TABLE "IssueRecheck" (
    "id" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "triggerBugId" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "commitSha" TEXT,
    "agentId" TEXT,
    "onBehalfOfUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IssueRecheck_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IssueRecheck_bugId_triggerBugId_onBehalfOfUserId_key" ON "IssueRecheck"("bugId", "triggerBugId", "onBehalfOfUserId");
CREATE INDEX "IssueRecheck_triggerBugId_idx" ON "IssueRecheck"("triggerBugId");
ALTER TABLE "IssueRecheck" ADD CONSTRAINT "IssueRecheck_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IssueRecheck" ADD CONSTRAINT "IssueRecheck_triggerBugId_fkey" FOREIGN KEY ("triggerBugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;
