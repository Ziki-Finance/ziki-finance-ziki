-- A ticket with nothing to reproduce, such as a new feature. On its own, before anything uses it.
ALTER TYPE "ReproductionResult" ADD VALUE IF NOT EXISTS 'not_relevant';
