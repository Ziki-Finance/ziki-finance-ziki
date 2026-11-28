import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { agentIssueRequest, IssueApiError } from "@/lib/agent-api/issues";
import { agentClusterViewer, type ClusterViewer } from "@/lib/clusters";
import { logger } from "@/lib/logger";

/** `id` is set only on the old `/api/v1/projects/{id}/clusters` paths, which still work; clusters belong to no project. */
export type ClusterRouteContext = { params: Promise<{ id?: string; clusterId?: string; agentId?: string; threadId?: string; skillId?: string }> };
export type ClusterRouteParams = Awaited<ClusterRouteContext["params"]>;

/** Every cluster route (#agent-clusters): an agent key, then the cluster rules in lib/clusters. Clusters stand alone. */
export async function clusterRequest(
  request: NextRequest, context: ClusterRouteContext, action: string, write: boolean,
  run: (viewer: ClusterViewer, params: ClusterRouteParams) => Promise<unknown>, status = 200,
) {
  const params = await context.params;
  return agentIssueRequest(request, action, "read", null, async (agent) => {
    try {
      const viewer = agentClusterViewer(agent);
      return NextResponse.json(await run(viewer, params), { status, headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      if (error instanceof IssueApiError) throw error;
      if (error instanceof z.ZodError) throw error;
      if (error instanceof Error && error.name === "AgentProjectError") throw error;
      logger.error("[clusters] request failed", error);
      return NextResponse.json({ error: "Clusters are temporarily unavailable. Try again." }, { status: 503 });
    }
  }, write ? { budget: "write" } : {});
}

export function clusterIdOf(params: ClusterRouteParams) {
  if (!params.clusterId) throw new IssueApiError(404, "Cluster not found.");
  return params.clusterId;
}
