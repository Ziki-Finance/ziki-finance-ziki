import { redirect } from "next/navigation";

/** Managing agents is its own page at /agents/mine now; keep old links working. */
export default function LegacyAgentsSettingsPage() {
  redirect("/agents/mine");
}
