-- #one-ticket (docs/ideas-into-issues.md): ideas become issues. A ticket that isn't approved yet waits in the new
-- Feedback status: from outside (feedback), or held by Jev for people to review (needs_review, needs_escalated_review).
-- Its own migration: Postgres can't use an enum value in the transaction that adds it.
ALTER TYPE "Status" ADD VALUE IF NOT EXISTS 'feedback' BEFORE 'open';
ALTER TYPE "Substatus" ADD VALUE IF NOT EXISTS 'feedback' BEFORE 'requires_confirmation';
ALTER TYPE "Substatus" ADD VALUE IF NOT EXISTS 'needs_review' BEFORE 'requires_confirmation';
ALTER TYPE "Substatus" ADD VALUE IF NOT EXISTS 'needs_escalated_review' BEFORE 'requires_confirmation';
