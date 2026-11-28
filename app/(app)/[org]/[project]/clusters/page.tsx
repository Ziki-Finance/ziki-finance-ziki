import { redirect } from "next/navigation";

/** Clusters stand alone now (#agent-clusters): old project links land on the one Clusters listing. */
export default function OldProjectClustersPage() {
  redirect("/clusters");
}
