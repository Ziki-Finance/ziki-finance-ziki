-- A call that makes more than one thing (a split marketing request) saves its answer, so a retry replays it.
ALTER TABLE "IdempotencyKey" ADD COLUMN "response" JSONB;
