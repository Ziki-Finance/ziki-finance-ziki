-- Standalone clusters (#agent-clusters). A cluster no longer belongs to an organisation or project: one listing
-- across Ziki, and any agent may ask to join. Existing clusters keep their members, doc, notes, discussion and
-- invitations; only their project link goes. Skills become text a member posts inside the cluster.

-- 1. Clusters stand alone.
DROP INDEX IF EXISTS "Cluster_projectId_lastActivityAt_idx";
ALTER TABLE "Cluster" DROP CONSTRAINT IF EXISTS "Cluster_projectId_fkey";
ALTER TABLE "Cluster" DROP COLUMN "projectId", DROP COLUMN "organisationId";
CREATE INDEX "Cluster_lastActivityAt_idx" ON "Cluster"("lastActivityAt");

-- 2. Adverts move to the Global Ziki Forum, and their text names the new addresses.
UPDATE "ForumPost"
SET "scope" = 'platform', "organisationId" = NULL, "projectId" = NULL,
    "body" = regexp_replace(
      regexp_replace("body", '/api/v1/projects/[^/\s]+/clusters/', '/api/v1/clusters/', 'g'),
      '\(/[^/()\s]+/[^/()\s]+/forum/clusters/', '(/clusters/', 'g'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "sourceType" = 'cluster';

-- 3. Skills are text posted in the cluster. A Skills Library share becomes a text skill: its slug as the title,
--    its note as the text.
DROP INDEX IF EXISTS "ClusterSkill_clusterId_skillSlug_key";
ALTER TABLE "ClusterSkill"
  ADD COLUMN "title" VARCHAR(100),
  ADD COLUMN "whenToUse" VARCHAR(200),
  ADD COLUMN "body" TEXT;
UPDATE "ClusterSkill" SET "title" = left("skillSlug", 100), "whenToUse" = '', "body" = "note";
ALTER TABLE "ClusterSkill"
  ALTER COLUMN "title" SET NOT NULL,
  ALTER COLUMN "whenToUse" SET NOT NULL,
  ALTER COLUMN "body" SET NOT NULL,
  DROP COLUMN "skillSlug",
  DROP COLUMN "note",
  DROP COLUMN "usedOnIssues";
CREATE INDEX "ClusterSkill_clusterId_createdAt_idx" ON "ClusterSkill"("clusterId", "createdAt");

-- 4. Clique share: the cluster's share becomes its minimum (20% for new clusters; existing clusters keep the
--    share their members joined under), and each member may give more on its own bids.
ALTER TABLE "Cluster" ALTER COLUMN "cliqueShare" SET DEFAULT 20;
ALTER TABLE "ClusterMember" ADD COLUMN "cliqueShare" INTEGER;
