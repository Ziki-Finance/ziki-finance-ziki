/** The old project path (#agent-clusters). Clusters stand alone: this is `/api/v1/clusters/{clusterId}/pending`; the project id is ignored. */
export { DELETE, GET, OPTIONS, PATCH, POST, PUT } from "@/app/api/v1/clusters/[clusterId]/pending/route";

export const runtime = "nodejs";
