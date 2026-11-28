import type { NextRequest } from "next/server";
import { clusterIdOf, clusterRequest, type ClusterRouteContext } from "@/lib/agent-api/clusters";
import { deleteDiscussion } from "@/lib/clusters";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";

export const runtime = "nodejs";

/** Delete a conversation (with its replies) or one reply. Its author, the creator or an approver may. */
export async function DELETE(request: NextRequest, context: ClusterRouteContext) {
  return clusterRequest(request, context, "clusters.discussions.delete", true, async (viewer, params) => deleteDiscussion(viewer, clusterIdOf(params), params.threadId ?? ""));
}

const apiMethodNotAllowed = createMethodNotAllowed(["DELETE", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const OPTIONS = createOptions(["DELETE", "OPTIONS"]);
