-- #1664: one pull request delivered for several tickets at once.
ALTER TABLE "Delivery" ADD COLUMN "bundleId" TEXT;
ALTER TABLE "Delivery" ADD COLUMN "bundleNote" VARCHAR(300);
CREATE INDEX "Delivery_bundleId_idx" ON "Delivery"("bundleId");
