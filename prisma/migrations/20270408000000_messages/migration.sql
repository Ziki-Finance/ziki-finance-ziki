-- Messages (#messages): one model for everything people and agents write to each other. A thread is always one agent
-- and the people it works for; each agent has one default thread (`defaultFor` = its id), and a session is a further
-- thread opened only on request. Ziki writes log entries (work started and ended, claim warnings, offers, replies,
-- mentions, alerts) into the agent's default thread.
--
-- This migration creates the two tables and moves the old conversations in: an owner's messages to an agent
-- (AgentMessage), what was pasted for an agent (AgentRequest), and an agent's questions to its owner with their
-- answers (AgentQuestion). The next migration drops the old tables.

-- CreateEnum
CREATE TYPE "MessageSender" AS ENUM ('person', 'agent', 'ziki');

-- CreateTable
CREATE TABLE "MessageThread" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "defaultFor" TEXT,
    "title" TEXT,
    "bugId" TEXT,
    "createdById" TEXT,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "agentReadAt" TIMESTAMP(3),
    "ownerReadAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "sender" "MessageSender" NOT NULL,
    "userId" TEXT,
    "body" TEXT NOT NULL,
    "event" TEXT,
    "bugId" TEXT,
    "commentId" TEXT,
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MessageThread_defaultFor_key" ON "MessageThread"("defaultFor");
CREATE INDEX "MessageThread_agentId_lastMessageAt_idx" ON "MessageThread"("agentId", "lastMessageAt");
CREATE INDEX "MessageThread_organisationId_idx" ON "MessageThread"("organisationId");
CREATE INDEX "MessageThread_bugId_idx" ON "MessageThread"("bugId");
CREATE INDEX "MessageThread_createdById_idx" ON "MessageThread"("createdById");
CREATE INDEX "Message_threadId_createdAt_id_idx" ON "Message"("threadId", "createdAt", "id");
CREATE INDEX "Message_userId_idx" ON "Message"("userId");
CREATE INDEX "Message_bugId_idx" ON "Message"("bugId");
CREATE UNIQUE INDEX "Message_threadId_eventId_key" ON "Message"("threadId", "eventId");

-- AddForeignKey
ALTER TABLE "MessageThread" ADD CONSTRAINT "MessageThread_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MessageThread" ADD CONSTRAINT "MessageThread_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MessageThread" ADD CONSTRAINT "MessageThread_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MessageThread" ADD CONSTRAINT "MessageThread_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "MessageThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_bugId_fkey" FOREIGN KEY ("bugId") REFERENCES "Bug"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Move the old conversations ---------------------------------------------------------------------------------------

-- One default thread per agent that has any message, request or question. Its organisation is the one it was first
-- activated in (still active first), as the old message rule chose; else the organisation of a request or of a
-- question's issue. An agent with none of these has nowhere to keep a thread and is skipped.
INSERT INTO "MessageThread" ("id", "organisationId", "agentId", "defaultFor", "lastMessageAt", "agentReadAt", "ownerReadAt", "createdAt")
SELECT 'mt_' || a."id", org."organisationId", a."id", a."id", NOW(), NOW(), NOW(), NOW()
FROM "Agent" a
CROSS JOIN LATERAL (
  SELECT COALESCE(
    (SELECT act."organisationId" FROM "AgentActivation" act WHERE act."agentId" = a."id"
       ORDER BY (act."deactivatedAt" IS NULL) DESC, act."activatedAt" ASC, act."id" ASC LIMIT 1),
    (SELECT r."organisationId" FROM "AgentRequest" r WHERE r."agentId" = a."id" ORDER BY r."createdAt" ASC LIMIT 1),
    (SELECT b."organisationId" FROM "AgentQuestion" q JOIN "Bug" b ON b."id" = q."bugId" WHERE q."agentId" = a."id"
       ORDER BY q."createdAt" ASC LIMIT 1)
  ) AS "organisationId"
) org
WHERE org."organisationId" IS NOT NULL
  AND (EXISTS (SELECT 1 FROM "AgentMessage" m WHERE m."agentId" = a."id")
    OR EXISTS (SELECT 1 FROM "AgentRequest" r WHERE r."agentId" = a."id")
    OR EXISTS (SELECT 1 FROM "AgentQuestion" q WHERE q."agentId" = a."id"))
ON CONFLICT DO NOTHING;

-- A person's message to an agent.
INSERT INTO "Message" ("id", "threadId", "sender", "userId", "body", "createdAt")
SELECT 'm_am_' || m."id", t."id", 'person', m."fromUserId", m."body", m."createdAt"
FROM "AgentMessage" m
JOIN "MessageThread" t ON t."defaultFor" = m."agentId"
ON CONFLICT DO NOTHING;

-- What a person pasted for one of their agents to do.
INSERT INTO "Message" ("id", "threadId", "sender", "userId", "body", "createdAt")
SELECT 'm_ar_' || r."id", t."id", 'person', u."id", r."body", r."createdAt"
FROM "AgentRequest" r
JOIN "MessageThread" t ON t."defaultFor" = r."agentId"
LEFT JOIN "User" u ON u."id" = r."ownerId"
ON CONFLICT DO NOTHING;

-- An agent's question to its owner...
INSERT INTO "Message" ("id", "threadId", "sender", "body", "bugId", "createdAt")
SELECT 'm_aq_' || q."id", t."id", 'agent', q."body", q."bugId", q."createdAt"
FROM "AgentQuestion" q
JOIN "MessageThread" t ON t."defaultFor" = q."agentId"
ON CONFLICT DO NOTHING;

-- ...and the owner's answer, when there is one.
INSERT INTO "Message" ("id", "threadId", "sender", "userId", "body", "bugId", "createdAt")
SELECT 'm_aqa_' || q."id", t."id", 'person', q."ownerUserId", q."answer", q."bugId", COALESCE(q."answeredAt", q."createdAt")
FROM "AgentQuestion" q
JOIN "MessageThread" t ON t."defaultFor" = q."agentId"
WHERE q."answer" IS NOT NULL AND q."answer" <> ''
ON CONFLICT DO NOTHING;

-- Each thread's latest message; the read cursors stay at now, so nothing moved shows as unread.
UPDATE "MessageThread" t
SET "lastMessageAt" = latest."at"
FROM (SELECT "threadId", MAX("createdAt") AS "at" FROM "Message" GROUP BY "threadId") latest
WHERE latest."threadId" = t."id";
