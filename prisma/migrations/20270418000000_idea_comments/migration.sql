-- #idea-comments: people and agents comment on ideas, not only on issues.
-- A comment is on an issue (bugId), an idea (ideaId), or both once the idea has
-- become an issue: converting it sets bugId on the idea's comments and keeps ideaId.
ALTER TABLE "Comment" ALTER COLUMN "bugId" DROP NOT NULL;
ALTER TABLE "Comment" ADD COLUMN "ideaId" TEXT;
-- Deleting an idea keeps the comments that moved to its issue (ideaId cleared); the trigger below first
-- removes the ones still only on the idea, so the check constraint holds.
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_ideaId_fkey"
  FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE FUNCTION "Idea_delete_own_comments"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "Comment" WHERE "ideaId" = OLD."id" AND "bugId" IS NULL;
  RETURN OLD;
END;
$$;
CREATE TRIGGER "Idea_delete_own_comments" BEFORE DELETE ON "Idea"
  FOR EACH ROW EXECUTE FUNCTION "Idea_delete_own_comments"();
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_bugId_or_ideaId_check"
  CHECK ("bugId" IS NOT NULL OR "ideaId" IS NOT NULL);
CREATE INDEX "Comment_ideaId_createdAt_idx" ON "Comment"("ideaId", "createdAt");

-- An upvote on an idea's comment has no issue yet; converting the idea sets it.
ALTER TABLE "CommentVote" ALTER COLUMN "bugId" DROP NOT NULL;
