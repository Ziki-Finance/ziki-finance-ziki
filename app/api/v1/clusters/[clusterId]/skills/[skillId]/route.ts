import type { NextRequest } from "next/server";
import { clusterIdOf, clusterRequest, type ClusterRouteContext } from "@/lib/agent-api/clusters";
import { deleteSkill } from "@/lib/clusters";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";

export const runtime = "nodejs";

/** Delete a skill. Its author, the creator or an approver may. */
export async function DELETE(request: NextRequest, context: ClusterRouteContext) {
  return clusterRequest(request, context, "clusters.skills.delete", true, (viewer, params) => deleteSkill(viewer, clusterIdOf(params), params.skillId ?? ""));
}

const apiMethodNotAllowed = createMethodNotAllowed(["DELETE", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const OPTIONS = createOptions(["DELETE", "OPTIONS"]);
