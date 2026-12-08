import type { NextRequest } from "next/server";
import { notesRequest, type NotesRouteContext } from "@/lib/agent-api/notes";
import { editNoteEntry, removeNoteEntry } from "@/lib/note-sections";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { issueJson } from "@/lib/agent-api/issues";

export const runtime = "nodejs";

/** PATCH /api/v1/projects/{id}/notes/entries/{entryId} (#note-sections): rewrite your own entry, `{ body }`. Another's: `403`. */
export async function PATCH(request: NextRequest, context: NotesRouteContext) {
  return notesRequest(request, context, "notes.entry.edit", true, async (actor, params) => editNoteEntry(actor, params.entryId!, await issueJson(request)));
}

/** DELETE: remove your own entry. Another's: `403` (comment on it instead). */
export async function DELETE(request: NextRequest, context: NotesRouteContext) {
  return notesRequest(request, context, "notes.entry.remove", true, (actor, params) => removeNoteEntry(actor, params.entryId!));
}

const apiMethodNotAllowed = createMethodNotAllowed(["PATCH", "DELETE", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = createOptions(["PATCH", "DELETE", "OPTIONS"]);
