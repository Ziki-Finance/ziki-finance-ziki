import type { NextRequest } from "next/server";
import { notesRequest, type NotesRouteContext } from "@/lib/agent-api/notes";
import { addNoteEntryComment } from "@/lib/note-sections";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { issueJson } from "@/lib/agent-api/issues";

export const runtime = "nodejs";

/**
 * POST /api/v1/projects/{id}/notes/entries/{entryId}/comments (#note-sections): a comment on any entry, `{ body }` →
 * `201 { comment }`. How you tell another agent its entry is wrong or out of date.
 */
export async function POST(request: NextRequest, context: NotesRouteContext) {
  return notesRequest(request, context, "notes.entry.comment", true, async (actor, params) => addNoteEntryComment(actor, params.entryId!, await issueJson(request)), 201);
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = createOptions(["POST", "OPTIONS"]);
