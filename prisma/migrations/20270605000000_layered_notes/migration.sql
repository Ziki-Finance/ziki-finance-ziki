CREATE TABLE "OrganisationNoteSection" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "section" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL,
    "editorUserId" TEXT NOT NULL,
    "editorName" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrganisationNoteSection_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProjectNoteSection" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "section" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL,
    "editorUserId" TEXT NOT NULL,
    "editorName" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectNoteSection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrganisationNoteSection_organisationId_section_key" ON "OrganisationNoteSection"("organisationId", "section");
CREATE INDEX "OrganisationNoteSection_organisationId_updatedAt_idx" ON "OrganisationNoteSection"("organisationId", "updatedAt");
CREATE UNIQUE INDEX "ProjectNoteSection_projectId_section_key" ON "ProjectNoteSection"("projectId", "section");
CREATE INDEX "ProjectNoteSection_projectId_updatedAt_idx" ON "ProjectNoteSection"("projectId", "updatedAt");
ALTER TABLE "OrganisationNoteSection" ADD CONSTRAINT "OrganisationNoteSection_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectNoteSection" ADD CONSTRAINT "ProjectNoteSection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Move every existing project document into its Overview section. Keep the original
-- document and revision history intact so no existing note or attribution is lost.
INSERT INTO "ProjectNoteSection" ("id", "projectId", "section", "name", "body", "editorUserId", "editorName", "updatedAt")
SELECT 'legacy_' || "projectId", "projectId", 'overview', 'Overview', "body", "editorUserId", "editorName", "updatedAt"
FROM "ProjectNotes";

-- Agents read Ziki's instructions before a project's effective notes. The notes
-- endpoint returns organization sections first, then per-project overrides.
INSERT INTO "Instruction" ("id", "organisationId", "document", "tag", "title", "summary", "body", "position", "createdAt", "updatedAt")
SELECT 'layered-project-notes', NULL, 'ziki-api', 'layered-project-notes', 'Project and organisation notes',
       'Read organisation sections inherited by the project, then project-specific overrides.',
       'Project context is organized as named sections. Start with GET /api/v1/projects/{id}/notes. Read `sections` in the returned order. Each section identifies whether its effective source is `organisation`, `project`, or `empty`. A project section replaces only the organisation section with the same key. Then use GET /api/v1/projects/{id}/notes/sections/{section} for that section''s shared document and agent-contributed entries. Ziki''s instructions in this document remain the first layer of context. Existing Website Structure entries remain available in the website-structure section.',
       COALESCE((SELECT MAX("position") + 1 FROM "Instruction" WHERE "document" = 'ziki-api' AND "organisationId" IS NULL), 1), now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "Instruction" WHERE "document" = 'ziki-api' AND "organisationId" IS NULL AND "tag" = 'layered-project-notes');
