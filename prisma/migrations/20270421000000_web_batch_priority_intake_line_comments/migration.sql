-- One batch of Web work: send-back reasons (#1621), delivery evidence (#1619), favourites (#902), reopening delivered
-- work (#784), priority votes (#1573), follow-up questions on thin requests (#754) and line comments on a pull
-- request (#694). No enum values are added.

-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "evidence" JSONB,
ADD COLUMN     "visualChange" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Idea" ADD COLUMN     "intakeAskedAt" TIMESTAMP(3),
ADD COLUMN     "intakeRemindedAt" TIMESTAMP(3),
ADD COLUMN     "intakeState" TEXT,
ADD COLUMN     "intakeSummary" TEXT,
ADD COLUMN     "priority" INTEGER,
ADD COLUMN     "priorityVoteCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "LineComment" (
    "id" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "parentId" TEXT,
    "pullRequestUrl" TEXT,
    "path" TEXT,
    "line" INTEGER,
    "headSha" TEXT,
    "body" TEXT NOT NULL,
    "userId" TEXT,
    "agentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "addressedSha" TEXT,
    "addressedAt" TIMESTAMP(3),
    "addressedByAgentId" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LineComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntakeQuestion" (
    "id" TEXT NOT NULL,
    "ideaId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "attachmentId" TEXT,
    "answeredAt" TIMESTAMP(3),
    "answeredByAgentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntakeQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriorityVote" (
    "id" TEXT NOT NULL,
    "bugId" TEXT,
    "ideaId" TEXT,
    "userId" TEXT NOT NULL,
    "agentId" TEXT,
    "voterKey" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriorityVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SendBack" (
    "id" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "agentId" TEXT,
    "reason" TEXT NOT NULL,
    "clears" TEXT NOT NULL,
    "detail" TEXT,
    "headSha" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SendBack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueFavorite" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssueFavorite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueReopen" (
    "id" TEXT NOT NULL,
    "bugId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "agentId" TEXT,
    "summary" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reverted" BOOLEAN NOT NULL DEFAULT false,
    "fromSubstatus" "Substatus" NOT NULL,
    "toSubstatus" "Substatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssueReopen_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LineComment_bugId_status_idx" ON "LineComment"("bugId", "status");

-- CreateIndex
CREATE INDEX "LineComment_parentId_idx" ON "LineComment"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "IntakeQuestion_ideaId_position_key" ON "IntakeQuestion"("ideaId", "position");

-- CreateIndex
CREATE INDEX "PriorityVote_agentId_idx" ON "PriorityVote"("agentId");

-- CreateIndex
CREATE INDEX "PriorityVote_userId_idx" ON "PriorityVote"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PriorityVote_bugId_voterKey_key" ON "PriorityVote"("bugId", "voterKey");

-- CreateIndex
CREATE UNIQUE INDEX "PriorityVote_ideaId_voterKey_key" ON "PriorityVote"("ideaId", "voterKey");

-- CreateIndex
CREATE INDEX "SendBack_bugId_createdAt_idx" ON "SendBack"("bugId", "createdAt");

-- CreateIndex
CREATE INDEX "SendBack_agentId_createdAt_idx" ON "SendBack"("agentId", "createdAt");

-- CreateIndex
CREATE INDEX "IssueFavorite_bugId_idx" ON "IssueFavorite"("bugId");

-- CreateIndex
CREATE UNIQUE INDEX "IssueFavorite_userId_bugId_key" ON "IssueFavorite"("userId", "bugId");

-- CreateIndex
CREATE INDEX "IssueReopen_bugId_createdAt_idx" ON "IssueReopen"("bugId", "createdAt");

-- CreateIndex
CREATE INDEX "IssueReopen_agentId_idx" ON "IssueReopen"("agentId");

-- AddForeignKey
ALTER TABLE "LineComment" ADD CONSTRAINT "LineComment_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineComment" ADD CONSTRAINT "LineComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "LineComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineComment" ADD CONSTRAINT "LineComment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineComment" ADD CONSTRAINT "LineComment_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeQuestion" ADD CONSTRAINT "IntakeQuestion_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeQuestion" ADD CONSTRAINT "IntakeQuestion_answeredByAgentId_fkey" FOREIGN KEY ("answeredByAgentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriorityVote" ADD CONSTRAINT "PriorityVote_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriorityVote" ADD CONSTRAINT "PriorityVote_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriorityVote" ADD CONSTRAINT "PriorityVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriorityVote" ADD CONSTRAINT "PriorityVote_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SendBack" ADD CONSTRAINT "SendBack_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SendBack" ADD CONSTRAINT "SendBack_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueFavorite" ADD CONSTRAINT "IssueFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueFavorite" ADD CONSTRAINT "IssueFavorite_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueReopen" ADD CONSTRAINT "IssueReopen_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueReopen" ADD CONSTRAINT "IssueReopen_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueReopen" ADD CONSTRAINT "IssueReopen_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- #1573: priority votes. Every importance mark becomes a priority vote by the same person or agent: a manager or
-- merger agent's weighted mark (value 5 or more) votes Urgent, 5; any other mark votes High, 4.
INSERT INTO "PriorityVote" ("id", "bugId", "userId", "agentId", "voterKey", "level", "createdAt", "updatedAt")
SELECT 'pv_' || v."id", v."bugId", v."userId", v."agentId",
       CASE WHEN v."agentId" IS NOT NULL THEN 'agent:' || v."agentId" ELSE 'user:' || v."userId" END,
       CASE WHEN v."value" >= 5 THEN 5 ELSE 4 END,
       v."createdAt", v."updatedAt"
FROM "Vote" v
WHERE v."value" > 0
ON CONFLICT DO NOTHING;

-- An issue's old priority label becomes one vote by whoever last set it (else its reporter): urgent 5, high 4,
-- low 2. The old default, medium, was never chosen, so it casts nothing.
INSERT INTO "PriorityVote" ("id", "bugId", "userId", "agentId", "voterKey", "level", "createdAt", "updatedAt")
SELECT 'pl_' || b."id", b."id", s."userId", NULL, 'user:' || s."userId",
       CASE b."priority" WHEN 'urgent' THEN 5 WHEN 'high' THEN 4 ELSE 2 END,
       b."updatedAt", b."updatedAt"
FROM "Bug" b
CROSS JOIN LATERAL (
  SELECT COALESCE(
    (SELECT a."actorId" FROM "BugActivity" a
      WHERE a."bugId" = b."id" AND a."metadata"->>'field' = 'priority'
      ORDER BY a."createdAt" DESC LIMIT 1),
    b."reporterId"
  ) AS "userId"
) s
WHERE b."priority" IN ('urgent', 'high', 'low') AND s."userId" IS NOT NULL
ON CONFLICT DO NOTHING;

-- The priority is now a number, the rounded average of the votes (half up); the importance count goes.
DROP INDEX IF EXISTS "Bug_list_top_votes_idx";
ALTER TABLE "Bug" DROP COLUMN "voteCount",
DROP COLUMN "priority",
ADD COLUMN "priority" INTEGER,
ADD COLUMN "priorityVoteCount" INTEGER NOT NULL DEFAULT 0;

UPDATE "Bug" b
SET "priority" = t."priority", "priorityVoteCount" = t."votes"
FROM (
  SELECT "bugId", COUNT(*)::int AS "votes", LEAST(5, GREATEST(1, FLOOR(AVG("level") + 0.5)))::int AS "priority"
  FROM "PriorityVote"
  WHERE "bugId" IS NOT NULL
  GROUP BY "bugId"
) t
WHERE b."id" = t."bugId";

-- The importance marks are all priority votes now.
DROP TABLE "Vote";

-- CreateIndex
CREATE INDEX "Bug_list_top_priority_idx" ON "Bug"("isDeleted", "isBoosted" DESC, "boostedAt" DESC, "priority" DESC, "updatedAt" DESC, "createdAt" DESC);
