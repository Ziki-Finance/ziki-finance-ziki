import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { activeIn } from "@/lib/agents/active-in";

/** The old per-agent conversation page: the conversation is the agent's thread in Messages now (#messages). */
export default async function LegacyAgentThreadPage({ params }: { params: Promise<{ agentId: string }> }) {
  const user = await requireUser();
  const { agentId } = await params;
  const organisationId = await currentOrganisationIdFor(user.id);
  const agent = organisationId
    ? await prisma.agent.findFirst({ where: { id: agentId, ...activeIn(organisationId) }, select: { id: true } })
    : null;
  if (!agent) notFound();
  redirect(`/messages?agent=${encodeURIComponent(agent.id)}`);
}
