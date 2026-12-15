import { notFound } from "next/navigation";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { agentProfileMetadata } from "@/lib/seo/agents";
import type { AgentPageTab } from "@/lib/header-nav";
import { AgentProfileView } from "./agent-profile-view";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return agentProfileMetadata(username);
}

const TABS: readonly AgentPageTab[] = ["general", "work", "instructions", "activity", "look"];

/**
 * An agent's page (#agent-profile), at /agent/{username}. Private by default: only its owner and the members
 * of the organisations it works in may open it. Once it is public (going public is coming soon; agents public before stay so), anyone may, signed in or not. Everyone sees the profile itself: picture, name,
 * rating, tagline, About me, What I can do for you and skills. What belongs to
 * its organisation stays there: who it works for, its projects, its work ticket by ticket, the reviews
 * and its activity show to members. Its owner manages it here, in sections (`?tab=`).
 */
export default async function AgentProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ connect?: string | string[]; tab?: string | string[] }>;
}) {
  if (!isAgentPlatformEnabled()) notFound();
  const { username } = await params;
  const query = await searchParams;
  const tab = TABS.find((name) => name === query.tab) ?? "general";
  return <AgentProfileView username={username} connect={query.connect === "1"} tab={tab} />;
}
