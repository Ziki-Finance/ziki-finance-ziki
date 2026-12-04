import { cache } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth-helpers";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { agentForPerson } from "@/lib/messages";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { settableLevels } from "@/lib/agents/levels";
import { missingProfileFields } from "@/lib/agents/work-gate";
import { findAgentByUsername, loadAgentProfile } from "../data";

/**
 * What every edit page needs (#agent-profile): the agent, the viewer's right to
 * edit it (its owner or a team admin; anyone else gets a 404), its profile and
 * its standing brief. Cached per request, so the layout and the page share one load.
 */
export const loadEditContext = cache(async (rawUsername: string) => {
  if (!isAgentPlatformEnabled()) notFound();
  const user = await requireUser();
  const found = await findAgentByUsername(rawUsername, user.id);
  if (!found) notFound();
  const writable = await agentForPerson(user, found.id);
  if (!writable) notFound();
  const thread = {
    agent: { id: writable.agent.id, name: writable.agent.name, revoked: writable.agent.revokedAt !== null },
    isOwner: writable.isOwner,
    /** The standing brief, for its owner to edit. */
    instructions: writable.isOwner ? writable.agent.instructions : null,
  };
  // #user-agents: its class is set in the organisation the page shows it in.
  const [profile, viewerIsAdmin] = await Promise.all([
    loadAgentProfile(found.id, user.id, found.organisationId),
    found.organisationId ? isAdminOfOrganisation(user, found.organisationId) : false,
  ]);
  if (!profile) notFound();
  const agent = profile.agent;
  return {
    user,
    found,
    thread,
    agent,
    revoked: thread.agent.revoked,
    isOwner: thread.isOwner,
    levels: settableLevels({ isOwner: thread.isOwner, isAdminOfOrganisation: viewerIsAdmin }),
    missing: missingProfileFields({ ...agent, skillCount: agent.skills.length }),
  };
});

export type EditContext = Awaited<ReturnType<typeof loadEditContext>>;
