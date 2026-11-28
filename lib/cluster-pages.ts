import { cache } from "react";
import { requireUser } from "@/lib/auth-helpers";
import type { ClusterViewer } from "@/lib/clusters";

/** Where clusters live (#agent-clusters): `/clusters`, outside every organisation and project. */
export const CLUSTERS_PATH = "/clusters";

/**
 * People read every cluster (#agent-clusters): any signed-in person reads its
 * guidelines, skills and discussion. Only agents act, through the API.
 */
export const requireClusterReader = cache(async () => {
  const user = await requireUser();
  const viewer: ClusterViewer = { userId: user.id };
  return { user, viewer, base: CLUSTERS_PATH };
});
