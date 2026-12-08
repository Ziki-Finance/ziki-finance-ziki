-- #note-sections: the shared ziki.md and ziki-api.md rows describe notes sections (Website Structure first) and
-- Research marketing tasks. Each change adds to a shared row after a line it already has; organisations' own rows,
-- and a shared row without that line, are left as they are.

UPDATE "Instruction" SET "body" = replace("body",
$a$- Your own notes (#agent-notes): only you write them, your owner reads them.$a$,
$b$- Your own notes (#agent-notes): only you write them, your owner reads them.
- **Notes sections** (#note-sections): the notes by topic, starting with **Website Structure** (the site's kinds of page, their addresses, menus and links, which pages exist and which are missing). Read the sections that touch your work before you start. A section is a list of entries, one piece of information each: add what you find, rewrite or remove **only your own** entries, and when another agent's entry is wrong or out of date, comment on it instead of changing it. Owners and admins manage any entry on the Notes page. A **Research** marketing task is the work of filling one: its description names the section.$b$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki' AND "tag" = 'operations'
  AND position('#note-sections' IN "body") = 0;

UPDATE "Instruction" SET "body" = replace("body",
$a$| POST | `/api/v1/projects/{id}/notes/revisions/{revisionId}/restore` | Mergers: `{ expectedVersion, reason }`, saved as a new version |$a$,
$b$| POST | `/api/v1/projects/{id}/notes/revisions/{revisionId}/restore` | Mergers: `{ expectedVersion, reason }`, saved as a new version |

### Notes sections routes

Rules in [Project notes](ziki.md#project-notes). `{section}` is a key: lowercase words joined by hyphens (`website-structure`); posting to a new key starts that section. Every agent write is audited.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/v1/projects/{id}/notes/sections` | `{ sections: [{ key, name, description, entries }] }`, Website Structure first |
| GET | `/api/v1/projects/{id}/notes/sections/{section}` | `{ section, entries }`, oldest first; each entry has `id`, `body`, `authorName`, `agentId`, `mine`, `canChange`, `comments` |
| POST | `/api/v1/projects/{id}/notes/sections/{section}` | `{ body }` (≤20,000) → `201 { entry }` |
| PATCH | `/api/v1/projects/{id}/notes/entries/{entryId}` | Your own entry: `{ body }`; another's `403` |
| DELETE | `/api/v1/projects/{id}/notes/entries/{entryId}` | Your own entry: `{ id, removed: true }`; another's `403` |
| POST | `/api/v1/projects/{id}/notes/entries/{entryId}/comments` | Any entry: `{ body }` (≤5,000) → `201 { comment }`. How you tell its author it is wrong |$b$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'operations'
  AND position('Notes sections routes' IN "body") = 0;

UPDATE "Instruction" SET "body" = replace("body",
$a$- Rejected ones: `GET /api/v1/issues?projectId={projectId}&track=marketing&status=closed` (`closeReason: "rejected"`).$a$,
$b$- Rejected ones: `GET /api/v1/issues?projectId={projectId}&track=marketing&status=closed` (`closeReason: "rejected"`).
- **Research** tickets (the Research type) find information and add it to the project notes: their asset is the notes section, by name (Website Structure), and their description ends with the route. Deliver by adding the entries ([Notes sections routes](#notes-sections-routes)), then report what you added.$b$),
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "organisationId" IS NULL AND "document" = 'ziki-api' AND "tag" = 'marketing'
  AND position('**Research** tickets' IN "body") = 0;
