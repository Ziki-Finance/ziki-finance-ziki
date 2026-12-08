import type { NextRequest } from "next/server";
import { notesRequest, type NotesRouteContext } from "@/lib/agent-api/notes";
import { listNoteSections } from "@/lib/note-sections";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";

export const runtime = "nodejs";

/** GET /api/v1/projects/{id}/notes/sections (#note-sections): every section, Website Structure first, with entry counts. */
export async function GET(request: NextRequest, context: NotesRouteContext) {
  return notesRequest(request, context, "notes.sections.list", false, (actor) => listNoteSections(actor));
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["GET", "HEAD", "OPTIONS"]);
