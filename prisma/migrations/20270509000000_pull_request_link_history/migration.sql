-- #1671: a ticket's pull request links, kept for good. Exactly one is current while the ticket has a link; Bug.pullRequestUrl
-- stays the current one, and the trigger below records every change to it, whichever code path makes it.

-- CreateEnum
CREATE TYPE "PullRequestLinkState" AS ENUM ('current', 'superseded', 'abandoned');

-- CreateTable
CREATE TABLE "IssuePullRequestLink" (
    "id" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "headSha" TEXT,
    "state" "PullRequestLinkState" NOT NULL DEFAULT 'current',
    "via" TEXT NOT NULL,
    "addedByUserId" TEXT,
    "addedByAgentId" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedVia" TEXT,
    "endedReason" TEXT,
    "endedByUserId" TEXT,
    "endedByAgentId" TEXT,

    CONSTRAINT "IssuePullRequestLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IssuePullRequestLink_bugId_addedAt_idx" ON "IssuePullRequestLink"("bugId", "addedAt");

-- AddForeignKey
ALTER TABLE "IssuePullRequestLink" ADD CONSTRAINT "IssuePullRequestLink_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssuePullRequestLink" ADD CONSTRAINT "IssuePullRequestLink_addedByUserId_fkey" FOREIGN KEY ("addedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssuePullRequestLink" ADD CONSTRAINT "IssuePullRequestLink_addedByAgentId_fkey" FOREIGN KEY ("addedByAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssuePullRequestLink" ADD CONSTRAINT "IssuePullRequestLink_endedByUserId_fkey" FOREIGN KEY ("endedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssuePullRequestLink" ADD CONSTRAINT "IssuePullRequestLink_endedByAgentId_fkey" FOREIGN KEY ("endedByAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- At most one current link per ticket.
CREATE UNIQUE INDEX "IssuePullRequestLink_one_current" ON "IssuePullRequestLink"("bugId") WHERE "state" = 'current';

-- Every change to Bug.pullRequestUrl ends the current link (superseded when another replaces it, abandoned when it is
-- removed) and records the new one. Code says how and who with transaction-local settings (lib/pull-request-links.ts):
-- ziki.pr_link_via, ziki.pr_link_reason, ziki.actor_user_id, ziki.actor_agent_id. Without them the change is still
-- recorded, as via 'other'. A new head commit on the same link updates the current row.
CREATE OR REPLACE FUNCTION ziki_pull_request_link_history() RETURNS trigger AS $$
DECLARE
  link_via text := coalesce(nullif(current_setting('ziki.pr_link_via', true), ''), 'other');
  link_reason text := nullif(current_setting('ziki.pr_link_reason', true), '');
  actor_user text := (SELECT "id" FROM "User" WHERE "id" = nullif(current_setting('ziki.actor_user_id', true), ''));
  actor_agent text := (SELECT "id" FROM "Agent" WHERE "id" = nullif(current_setting('ziki.actor_agent_id', true), ''));
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."pullRequestUrl" IS NOT DISTINCT FROM OLD."pullRequestUrl" THEN
    IF NEW."pullRequestHeadSha" IS NOT NULL AND NEW."pullRequestHeadSha" IS DISTINCT FROM OLD."pullRequestHeadSha" THEN
      UPDATE "IssuePullRequestLink" SET "headSha" = NEW."pullRequestHeadSha"
       WHERE "bugId" = NEW."id" AND "state" = 'current';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    UPDATE "IssuePullRequestLink"
       SET "state" = CASE WHEN NEW."pullRequestUrl" IS NULL THEN 'abandoned'::"PullRequestLinkState" ELSE 'superseded'::"PullRequestLinkState" END,
           "endedAt" = CURRENT_TIMESTAMP, "endedVia" = link_via, "endedReason" = link_reason,
           "endedByUserId" = actor_user, "endedByAgentId" = actor_agent
     WHERE "bugId" = NEW."id" AND "state" = 'current';
  END IF;
  IF NEW."pullRequestUrl" IS NOT NULL THEN
    INSERT INTO "IssuePullRequestLink" ("id", "bugId", "url", "headSha", "state", "via", "addedByUserId", "addedByAgentId", "addedAt")
    VALUES ('prl_' || replace(gen_random_uuid()::text, '-', ''), NEW."id", NEW."pullRequestUrl", NEW."pullRequestHeadSha", 'current',
            link_via, actor_user, actor_agent, CURRENT_TIMESTAMP);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Backfill, oldest knowledge last so nothing is recorded twice for one ticket and address.
-- 1. Each ticket's current link.
INSERT INTO "IssuePullRequestLink" ("id", "bugId", "url", "headSha", "state", "via", "addedByUserId", "addedByAgentId", "addedAt")
SELECT 'prl_' || replace(gen_random_uuid()::text, '-', ''), b."id", b."pullRequestUrl", b."pullRequestHeadSha", 'current', 'backfill',
       NULL, d."agentId",
       coalesce(d."createdAt", b."updatedAt")
  FROM "Bug" b
  LEFT JOIN LATERAL (
    SELECT dd."agentId", dd."createdAt" FROM "Delivery" dd
     WHERE dd."bugId" = b."id" AND dd."pullRequestUrl" = b."pullRequestUrl"
     ORDER BY dd."createdAt" DESC LIMIT 1
  ) d ON true
 WHERE b."pullRequestUrl" IS NOT NULL AND b."pullRequestUrl" <> '';

-- 2. Links removed from a ticket (a manager agent cleared it, GitHub closed it unmerged, a person removed it): abandoned.
INSERT INTO "IssuePullRequestLink" ("id", "bugId", "url", "state", "via", "addedAt", "endedAt", "endedVia", "endedReason", "endedByUserId")
SELECT DISTINCT ON (a."bugId", a."metadata"->>'from')
       'prl_' || replace(gen_random_uuid()::text, '-', ''), a."bugId", a."metadata"->>'from', 'abandoned', 'backfill',
       a."createdAt", a."createdAt", coalesce(a."metadata"->>'via', 'other'), a."metadata"->>'reason',
       (SELECT u."id" FROM "User" u WHERE u."id" = a."actorId")
  FROM "BugActivity" a
 WHERE a."metadata"->>'field' = 'pullRequestUrl'
   AND coalesce(a."metadata"->>'from', '') <> ''
   AND (a."metadata"->'to' IS NULL OR jsonb_typeof(a."metadata"->'to') = 'null')
   AND NOT EXISTS (SELECT 1 FROM "IssuePullRequestLink" l WHERE l."bugId" = a."bugId" AND l."url" = a."metadata"->>'from')
 ORDER BY a."bugId", a."metadata"->>'from', a."createdAt" DESC;

-- 3. Links replaced by another (an earlier delivery's, one swapped or edited away): superseded.
INSERT INTO "IssuePullRequestLink" ("id", "bugId", "url", "headSha", "state", "via", "addedByAgentId", "addedAt", "endedVia")
SELECT DISTINCT ON (d."bugId", d."pullRequestUrl")
       'prl_' || replace(gen_random_uuid()::text, '-', ''), d."bugId", d."pullRequestUrl", d."headSha", 'superseded', 'delivery',
       d."agentId", d."createdAt", 'backfill'
  FROM "Delivery" d
 WHERE coalesce(d."pullRequestUrl", '') <> ''
   AND NOT EXISTS (SELECT 1 FROM "IssuePullRequestLink" l WHERE l."bugId" = d."bugId" AND l."url" = d."pullRequestUrl")
 ORDER BY d."bugId", d."pullRequestUrl", d."createdAt" DESC;

INSERT INTO "IssuePullRequestLink" ("id", "bugId", "url", "state", "via", "addedAt", "endedVia")
SELECT DISTINCT ON (a."bugId", a."metadata"->>'from')
       'prl_' || replace(gen_random_uuid()::text, '-', ''), a."bugId", a."metadata"->>'from', 'superseded', 'backfill',
       a."createdAt", coalesce(a."metadata"->>'via', 'other')
  FROM "BugActivity" a
 WHERE a."metadata"->>'field' = 'pullRequestUrl'
   AND coalesce(a."metadata"->>'from', '') <> ''
   AND jsonb_typeof(a."metadata"->'to') = 'string'
   AND NOT EXISTS (SELECT 1 FROM "IssuePullRequestLink" l WHERE l."bugId" = a."bugId" AND l."url" = a."metadata"->>'from')
 ORDER BY a."bugId", a."metadata"->>'from', a."createdAt" DESC;

-- 4. Old-repository addresses that link repairs replaced (#repair-pr-link): superseded, so the history is one record.
INSERT INTO "IssuePullRequestLink" ("id", "bugId", "url", "state", "via", "addedByUserId", "addedByAgentId", "addedAt", "endedVia", "endedReason")
SELECT 'prl_' || replace(gen_random_uuid()::text, '-', ''), r."bugId", r."originalUrl", 'superseded', 'backfill',
       (SELECT u."id" FROM "User" u WHERE u."id" = r."onBehalfOfUserId"), (SELECT g."id" FROM "Agent" g WHERE g."id" = r."agentId"),
       r."createdAt", 'repair', 'The repository was renamed; the link was repaired to its current address.'
  FROM "PullRequestLinkRepair" r
 WHERE NOT EXISTS (SELECT 1 FROM "IssuePullRequestLink" l WHERE l."bugId" = r."bugId" AND l."url" = r."originalUrl");

-- The trigger starts after the backfill, so the backfill isn't recorded twice.
CREATE TRIGGER "Bug_pull_request_link_history"
AFTER INSERT OR UPDATE OF "pullRequestUrl", "pullRequestHeadSha" ON "Bug"
FOR EACH ROW EXECUTE FUNCTION ziki_pull_request_link_history();
