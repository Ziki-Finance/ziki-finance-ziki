-- Security work (#security-track) is the work whose type is the organisation's Security type (IssueType.security).
-- Its type moves to the security track, and so does every idea and issue of that type.
UPDATE "IssueType" SET "track" = 'security' WHERE "security" = true AND "track" <> 'security';

UPDATE "Bug" b SET "track" = 'security'
FROM "IssueType" t
WHERE b."typeId" = t."id" AND t."security" = true AND b."track" <> 'security';

UPDATE "Idea" i SET "track" = 'security'
FROM "IssueType" t
WHERE i."typeId" = t."id" AND t."security" = true AND i."track" <> 'security';

-- The one rule, wherever an idea or issue is written: a Security type puts it on the security track, and leaving
-- that type puts it back on the product track. Marketing work keeps its track.
CREATE OR REPLACE FUNCTION "work_track_from_type"() RETURNS trigger AS $$
DECLARE
  is_security boolean;
BEGIN
  IF NEW."typeId" IS NULL THEN
    is_security := false;
  ELSE
    SELECT t."security" INTO is_security FROM "IssueType" t WHERE t."id" = NEW."typeId";
  END IF;
  IF COALESCE(is_security, false) THEN
    NEW."track" := 'security';
  ELSIF NEW."track" = 'security' THEN
    NEW."track" := 'product';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "Bug_track_from_type" ON "Bug";
CREATE TRIGGER "Bug_track_from_type"
  BEFORE INSERT OR UPDATE OF "typeId", "track" ON "Bug"
  FOR EACH ROW EXECUTE FUNCTION "work_track_from_type"();

DROP TRIGGER IF EXISTS "Idea_track_from_type" ON "Idea";
CREATE TRIGGER "Idea_track_from_type"
  BEFORE INSERT OR UPDATE OF "typeId", "track" ON "Idea"
  FOR EACH ROW EXECUTE FUNCTION "work_track_from_type"();
