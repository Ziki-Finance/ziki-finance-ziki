-- #786: an issue closed as done elsewhere names the issue and/or pull request that did the work.
ALTER TABLE "Bug" ADD COLUMN "doneByIssueId" TEXT;
ALTER TABLE "Bug" ADD COLUMN "doneByPullRequestUrl" TEXT;
CREATE INDEX "Bug_doneByIssueId_idx" ON "Bug"("doneByIssueId");
ALTER TABLE "Bug" ADD CONSTRAINT "Bug_doneByIssueId_fkey" FOREIGN KEY ("doneByIssueId") REFERENCES "Bug"("id") ON DELETE SET NULL ON UPDATE CASCADE;
