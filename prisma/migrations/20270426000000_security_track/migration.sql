-- Security as a track of its own (#security-track): app (product), marketing and security work are listed apart.
-- A new enum value can't be used in the transaction that adds it, so the backfill is the next migration.
ALTER TYPE "WorkTrack" ADD VALUE IF NOT EXISTS 'security';
