-- Messages (#messages), part 2: drop what Messages replaced. The conversations were moved by 20270408000000_messages.
--
-- Gone: notifications (Notification) and watching (IssueWatch) with the email preferences on User; the agent inbox
-- (AgentInboxItem), now Ziki entries in the agent's thread; questions and escalations (AgentQuestion), messages to an
-- agent (AgentMessage) and requests (AgentRequest), now messages; support requests (SupportThread, ThreadMessage);
-- and waiting on the owner (#606): IssueClaim.waitingOnOwnerSince and Project.ownerWaitCapMinutes. Messages never
-- pause a claim's clocks.
--
-- Nothing else hangs off these tables, so dropping them deletes no other rows. Their own foreign keys go first.

ALTER TABLE "IssueWatch" DROP CONSTRAINT IF EXISTS "IssueWatch_userId_fkey";
ALTER TABLE "IssueWatch" DROP CONSTRAINT IF EXISTS "IssueWatch_bugId_fkey";
ALTER TABLE "Notification" DROP CONSTRAINT IF EXISTS "Notification_userId_fkey";
ALTER TABLE "Notification" DROP CONSTRAINT IF EXISTS "Notification_organisationId_fkey";
ALTER TABLE "Notification" DROP CONSTRAINT IF EXISTS "Notification_bugId_fkey";
ALTER TABLE "AgentQuestion" DROP CONSTRAINT IF EXISTS "AgentQuestion_agentId_fkey";
ALTER TABLE "AgentQuestion" DROP CONSTRAINT IF EXISTS "AgentQuestion_ownerUserId_fkey";
ALTER TABLE "AgentQuestion" DROP CONSTRAINT IF EXISTS "AgentQuestion_bugId_fkey";
ALTER TABLE "AgentMessage" DROP CONSTRAINT IF EXISTS "AgentMessage_agentId_fkey";
ALTER TABLE "AgentMessage" DROP CONSTRAINT IF EXISTS "AgentMessage_fromUserId_fkey";
ALTER TABLE "AgentInboxItem" DROP CONSTRAINT IF EXISTS "AgentInboxItem_agentId_fkey";
ALTER TABLE "AgentInboxItem" DROP CONSTRAINT IF EXISTS "AgentInboxItem_eventId_fkey";
ALTER TABLE "AgentRequest" DROP CONSTRAINT IF EXISTS "AgentRequest_agentId_fkey";
ALTER TABLE "ThreadMessage" DROP CONSTRAINT IF EXISTS "ThreadMessage_threadId_fkey";
ALTER TABLE "ThreadMessage" DROP CONSTRAINT IF EXISTS "ThreadMessage_authorUserId_fkey";
ALTER TABLE "ThreadMessage" DROP CONSTRAINT IF EXISTS "ThreadMessage_authorAgentId_fkey";
ALTER TABLE "SupportThread" DROP CONSTRAINT IF EXISTS "SupportThread_organisationId_fkey";
ALTER TABLE "SupportThread" DROP CONSTRAINT IF EXISTS "SupportThread_bugId_fkey";
ALTER TABLE "SupportThread" DROP CONSTRAINT IF EXISTS "SupportThread_requesterUserId_fkey";
ALTER TABLE "SupportThread" DROP CONSTRAINT IF EXISTS "SupportThread_assigneeAgentId_fkey";

DROP TABLE IF EXISTS "IssueWatch";
DROP TABLE IF EXISTS "Notification";
DROP TABLE IF EXISTS "AgentQuestion";
DROP TABLE IF EXISTS "AgentMessage";
DROP TABLE IF EXISTS "AgentInboxItem";
DROP TABLE IF EXISTS "AgentRequest";
DROP TABLE IF EXISTS "ThreadMessage";
DROP TABLE IF EXISTS "SupportThread";
DROP TYPE IF EXISTS "SupportThreadStatus";

ALTER TABLE "User" DROP COLUMN IF EXISTS "emailNotifications",
  DROP COLUMN IF EXISTS "notifyMentions",
  DROP COLUMN IF EXISTS "notifyAssignments",
  DROP COLUMN IF EXISTS "notifyStatusChanges";
ALTER TABLE "Project" DROP COLUMN IF EXISTS "ownerWaitCapMinutes";
ALTER TABLE "IssueClaim" DROP COLUMN IF EXISTS "waitingOnOwnerSince";
