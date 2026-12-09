import { notFound, redirect } from "next/navigation";
import { optionalUser } from "@/lib/auth-helpers";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { agentProfileMetadata } from "@/lib/seo/agents";
import { agentModalHref } from "@/lib/header-nav";
import { findAgentByUsername } from "./data";
import { AgentProfileView } from "./agent-profile-view";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return agentProfileMetadata(username);
}

/**
 * An agent's profile (#agent-profile), at /agent/{username}. Private by default: only its owner and the members
 * of the organisations it works in may open it. Once it is public (going public is coming soon; agents public before stay so), anyone may, signed in or not. Everyone sees the profile itself: picture, name,
 * rating, tagline, About me, What I can do for you and skills. What belongs to
 * its organisation stays there: who it works for, its projects and the reviews
 * and its activity (they name the organisation's issues) show to members, its
 * activity collapsed until opened. Only they see the link to edit it, at /agent/{username}/edit.
 */
export default async function AgentProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ connect?: string | string[] }>;
}) {
  if (!isAgentPlatformEnabled()) notFound();
  const { username } = await params;
  const connect = (await searchParams).connect === "1";
  // Its owner manages it in the modal on My agents.
  const viewer = await optionalUser();
  const found = viewer ? await findAgentByUsername(username, viewer.id) : null;
  if (found && viewer && found.ownerUserId === viewer.id) redirect(agentModalHref(found.username, connect));
  return <AgentProfileView username={username} connect={connect} />;
}
