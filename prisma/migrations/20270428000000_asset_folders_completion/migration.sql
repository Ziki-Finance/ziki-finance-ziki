-- #asset-folders: an asset can be a folder of sub-assets (a page for every car: the Car pages folder, a sub-asset per
-- car), one level deep. #asset-completion: how complete an asset is, 0-100, as Ziki's LLM judges it from the asset
-- and its work, and why.
ALTER TABLE "MarketingAsset" ADD COLUMN "isFolder" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MarketingAsset" ADD COLUMN "parentId" TEXT;
ALTER TABLE "MarketingAsset" ADD COLUMN "completion" INTEGER;
ALTER TABLE "MarketingAsset" ADD COLUMN "completionNote" TEXT;
ALTER TABLE "MarketingAsset" ADD COLUMN "completionRatedAt" TIMESTAMP(3);

ALTER TABLE "MarketingAsset" ADD CONSTRAINT "MarketingAsset_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "MarketingAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MarketingAsset" ADD CONSTRAINT "MarketingAsset_completion_range" CHECK ("completion" IS NULL OR ("completion" >= 0 AND "completion" <= 100));
ALTER TABLE "MarketingAsset" ADD CONSTRAINT "MarketingAsset_parent_not_self" CHECK ("parentId" IS NULL OR "parentId" <> "id");

CREATE INDEX "MarketingAsset_parentId_idx" ON "MarketingAsset"("parentId");
