-- #1707: approving a Feedback ticket is called Verify (and delivered work Accept). Renames the review fields, the
-- review decision and the stored names agents and webhooks read: issue.approved becomes issue.verified.

ALTER TABLE "Bug" RENAME COLUMN "reviewApprovalsNeeded" TO "reviewVerificationsNeeded";
ALTER TABLE "Organisation" RENAME COLUMN "reviewApprovalsNeeded" TO "reviewVerificationsNeeded";
ALTER TABLE "Organisation" RENAME COLUMN "escalatedReviewApprovalsNeeded" TO "escalatedReviewVerificationsNeeded";

ALTER TYPE "IdeaReviewDecision" RENAME VALUE 'approve' TO 'verify';

-- Events agents read from their feed and webhooks.
UPDATE "AgentEvent"
SET type = 'issue.verified',
    payload = replace(replace(replace(replace(payload::text,
      '"approvedByUserIds":', '"verifiedByUserIds":'),
      '"selfApprovedByUserIds":', '"selfVerifiedByUserIds":'),
      '"via": "agent_approve"', '"via": "agent_verify"'),
      '"via": "jev_auto_approve"', '"via": "jev_auto_verify"')::jsonb
WHERE type = 'issue.approved';

UPDATE "WebhookSubscription" SET events = array_replace(events, 'issue.approved', 'issue.verified')
WHERE 'issue.approved' = ANY(events);

-- The agents' audit trail.
UPDATE "AgentAuditEvent" SET action = 'issues.verify' WHERE action = 'issues.approve';
UPDATE "AgentAuditEvent"
SET action = 'issue.verified',
    payload = replace(payload::text, '"via": "agent_approve"', '"via": "agent_verify"')::jsonb
WHERE action = 'issue.approved';

-- Activity entries: a ticket moved out of Feedback.
UPDATE "BugActivity"
SET metadata = replace(replace(replace(replace(replace(metadata::text,
      '"approved": true', '"verified": true'),
      '"approvedByUserIds":', '"verifiedByUserIds":'),
      '"selfApprovedByUserIds":', '"selfVerifiedByUserIds":'),
      '"via": "agent_approve"', '"via": "agent_verify"'),
      '"via": "jev_auto_approve"', '"via": "jev_auto_verify"')::jsonb
WHERE type = 'status_changed' AND metadata ? 'approved';

UPDATE "BugActivity" SET summary = replace(summary, 'Approved: moved to Open', 'Verified: moved to Open')
WHERE summary LIKE 'Approved: moved to Open%';
UPDATE "BugActivity" SET summary = replace(summary, '(self-approved)', '(self-verified)')
WHERE summary LIKE '%(self-approved)';
