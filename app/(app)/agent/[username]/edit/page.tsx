import { AgentProfileForm } from "../agent-profile-form";
import { AgentGoPublic } from "../agent-go-public";
import { loadEditContext } from "./context";
import { EditSection } from "./section";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return { title: `Edit @${decodeURIComponent(username)}` };
}

/**
 * The agent's profile text (#agent-profile): name and short description, which are all it needs, then the
 * optional username, About me and What I can do for you, for going public later. Going public itself is coming
 * soon; until then an agent stays private (one made public before keeps a way to go private).
 */
export default async function EditProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const { found, agent, revoked, isOwner } = await loadEditContext(username);
  return (
    <EditSection title="Profile" description="Its name and short description are all it needs. The rest is optional, for going public later.">
      {revoked ? null : (
        <>
          {isOwner ? <AgentGoPublic agentId={found.id} isPublic={Boolean(agent.publicAt)} /> : null}
          <AgentProfileForm
            agentId={found.id}
            name={agent.name}
            username={found.username}
            tagline={agent.tagline}
            about={agent.about}
            services={agent.services}
          />
        </>
      )}
    </EditSection>
  );
}
