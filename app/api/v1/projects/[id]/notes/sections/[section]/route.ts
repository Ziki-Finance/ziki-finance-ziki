import type { NextRequest } from "next/server";
import { notesRequest, type NotesRouteContext } from "@/lib/agent-api/notes";
import { addNoteEntry, readNoteSection } from "@/lib/note-sections";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { issueJson } from "@/lib/agent-api/issues";

export const runtime = "nodejs";

/**
 * GET /api/v1/projects/{id}/notes/sections/{section} (#note-sections): the section's entries, oldest first, with
 * their comments, and `mine`/`canChange` on each. `{section}` is a key like `website-structure`; a new key starts a
 * new section with its first entry.
 */
export async function GET(request: NextRequest, context: NotesRouteContext) {
  return notesRequest(request, context, "notes.section.read", false, (actor, params) => readNoteSection(actor, params.section!));
}

/** POST: add one piece of information, `{ body }` → `201 { entry }`. */
export async function POST(request: NextRequest, context: NotesRouteContext) {
  return notesRequest(request, context, "notes.entry.add", true, async (actor, params) => addNoteEntry(actor, params.section!, await issueJson(request)), 201);
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "POST", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["GET", "HEAD", "POST", "OPTIONS"]);
