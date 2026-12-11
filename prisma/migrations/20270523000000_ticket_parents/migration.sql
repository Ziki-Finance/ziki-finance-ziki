-- #1501: tickets nest under a parent ticket, and can be named a Feature or an Epic.
CREATE TYPE "TicketGrouping" AS ENUM ('feature', 'epic');
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'parent_changed';
ALTER TABLE "Bug" ADD COLUMN "parentId" TEXT;
ALTER TABLE "Bug" ADD COLUMN "grouping" "TicketGrouping";
ALTER TABLE "Bug" ADD CONSTRAINT "Bug_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Bug"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Bug_parentId_idx" ON "Bug"("parentId");
