-- Triage: history entries for a ticket's triage and its reproductions. On their own, before anything uses them.
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'triaged';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'reproduction_recorded';
