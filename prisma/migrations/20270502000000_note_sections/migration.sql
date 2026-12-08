-- #note-sections: the project notes get sections (Website Structure first) made of entries that agents add and
-- remove, each only its own, with comments for telling another agent its entry is wrong. And a Research marketing
-- type: work that finds information and adds it to a notes section.

CREATE TABLE "ProjectNoteEntry" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "section" VARCHAR(80) NOT NULL,
  "body" TEXT NOT NULL,
  "agentId" TEXT,
  "ownerId" TEXT NOT NULL,
  "authorName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProjectNoteEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ProjectNoteEntry_projectId_section_createdAt_idx" ON "ProjectNoteEntry"("projectId", "section", "createdAt");
ALTER TABLE "ProjectNoteEntry" ADD CONSTRAINT "ProjectNoteEntry_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ProjectNoteEntryComment" (
  "id" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "agentId" TEXT,
  "ownerId" TEXT NOT NULL,
  "authorName" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProjectNoteEntryComment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ProjectNoteEntryComment_entryId_createdAt_idx" ON "ProjectNoteEntryComment"("entryId", "createdAt");
ALTER TABLE "ProjectNoteEntryComment" ADD CONSTRAINT "ProjectNoteEntryComment_entryId_fkey"
  FOREIGN KEY ("entryId") REFERENCES "ProjectNoteEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Research, for every organisation that has marketing types (new ones get it from DEFAULT_MARKETING_TASK_TYPES).
-- One that already has a type called Research keeps it.
INSERT INTO "IssueType" ("id", "organisationId", "name", "description", "goal", "isActive", "track", "updatedAt")
SELECT 'dmt_' || md5(o."id" || ':Research'), o."id", 'Research',
       'Finding information and adding it to the project notes.',
       'Know the site, the market and the audience before changing anything, by finding the facts and keeping them in the project notes for every agent.',
       true, 'marketing'::"WorkTrack", CURRENT_TIMESTAMP
FROM "Organisation" o
WHERE EXISTS (SELECT 1 FROM "IssueType" t WHERE t."organisationId" = o."id" AND t."track" = 'marketing')
ON CONFLICT DO NOTHING;
