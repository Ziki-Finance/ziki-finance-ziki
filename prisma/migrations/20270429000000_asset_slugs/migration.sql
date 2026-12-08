-- #asset-slugs: every marketing asset gets a short slug for its address (/<org>/marketing/assets/about-us) instead of
-- its id. Made from the name the way lib/marketing/asset-slug.ts makes it: lower case, words joined by dashes, at most
-- 40 characters cut at a dash; a slug already taken in the organisation gets -2, -3 ... (oldest asset first).
ALTER TABLE "MarketingAsset" ADD COLUMN "slug" TEXT;

DO $$
DECLARE
  asset RECORD;
  base TEXT;
  candidate TEXT;
  n INTEGER;
BEGIN
  FOR asset IN SELECT "id", "organisationId", "name" FROM "MarketingAsset" ORDER BY "createdAt", "id" LOOP
    base := trim(both '-' from regexp_replace(lower(asset."name"), '[^a-z0-9]+', '-', 'g'));
    -- Too long: cut after a whole word, or at 40 when it is one long word.
    IF length(base) > 40 THEN
      IF position('-' IN left(base, 41)) > 0 THEN
        base := regexp_replace(left(base, 41), '-[^-]*$', '');
      ELSE
        base := left(base, 40);
      END IF;
    END IF;
    base := trim(both '-' from base);
    IF base = '' THEN base := 'asset'; END IF;
    candidate := base;
    n := 1;
    WHILE EXISTS (SELECT 1 FROM "MarketingAsset" WHERE "organisationId" = asset."organisationId" AND "slug" = candidate) LOOP
      n := n + 1;
      candidate := base || '-' || n;
    END LOOP;
    UPDATE "MarketingAsset" SET "slug" = candidate WHERE "id" = asset."id";
  END LOOP;
END $$;

ALTER TABLE "MarketingAsset" ALTER COLUMN "slug" SET NOT NULL;
CREATE UNIQUE INDEX "MarketingAsset_organisationId_slug_key" ON "MarketingAsset"("organisationId", "slug");
