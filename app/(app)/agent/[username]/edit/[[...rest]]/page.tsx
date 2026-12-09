import { redirect } from "next/navigation";
import { agentEditHref } from "@/lib/header-nav";

/** The old edit pages (/agent/{username}/edit/…): everything moved into the agent's modal on My agents. */
export default async function OldAgentEditPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  redirect(agentEditHref(decodeURIComponent(username)));
}
