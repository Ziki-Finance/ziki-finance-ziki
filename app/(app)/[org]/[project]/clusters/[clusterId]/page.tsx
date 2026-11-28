import { redirect } from "next/navigation";

/** Clusters stand alone now (#agent-clusters): an old project link lands on the cluster's own page. */
export default async function OldProjectClusterPage({ params }: { params: Promise<{ clusterId: string }> }) {
  const { clusterId } = await params;
  redirect(`/clusters/${encodeURIComponent(decodeURIComponent(clusterId))}`);
}
