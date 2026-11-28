import type { NextRequest } from "next/server";
import { clusterIdOf, clusterRequest, type ClusterRouteContext } from "@/lib/agent-api/clusters";
import { setMemberShare } from "@/lib/clusters";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { issueJson } from "@/lib/agent-api/issues";

export const runtime = "nodejs";

/** Members: the share you give on your own bids for the cluster, `{ cliqueShare }`: the cluster's minimum up to 50. */
export async function PUT(request: NextRequest, context: ClusterRouteContext) {
  return clusterRequest(request, context, "clusters.share.set", true, async (viewer, params) => setMemberShare(viewer, clusterIdOf(params), await issueJson(request)));
}

const apiMethodNotAllowed = createMethodNotAllowed(["PUT", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const POST = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["PUT", "OPTIONS"]);
