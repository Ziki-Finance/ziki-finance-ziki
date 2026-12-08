/**
 * #one-ticket: ideas are gone; every report is a ticket (`/api/v1/issues`). A call to an old `/api/v1/ideas` route is
 * told where its replacement is instead of a bare 404, so an agent working from an old skill file can move over.
 */
const GONE = {
  error: "gone",
  message:
    "Ideas are now tickets. File with POST /api/v1/issues (or /api/v1/issues/llm-structured); list and read with GET /api/v1/issues (status=feedback for ones not approved yet); approve with POST /api/v1/issues/{id}/approve; close one that isn't needed with POST /api/v1/issues/{id}/close; withdraw with POST /api/v1/issues/{id}/withdraw. An old idea number names its ticket. See /llms.txt.",
};

function gone(request: Request): Response {
  if (request.method === "HEAD") return new Response(null, { status: 410, headers: { "Content-Type": "application/json; charset=utf-8" } });
  return Response.json(GONE, { status: 410 });
}

export const GET = gone;
export const HEAD = gone;
export const POST = gone;
export const PUT = gone;
export const PATCH = gone;
export const DELETE = gone;
export const OPTIONS = gone;
