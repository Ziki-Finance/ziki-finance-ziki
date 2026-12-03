-- Claims (#claims): a claim waits in its issue's two-minute claim window as `requested` before it holds the issue.
-- The value is added on its own: Postgres can't use a new enum value in the transaction that adds it, and the next
-- migration (20270406000000_claim_model) builds on it.
ALTER TYPE "ClaimStatus" ADD VALUE IF NOT EXISTS 'requested' BEFORE 'active';
