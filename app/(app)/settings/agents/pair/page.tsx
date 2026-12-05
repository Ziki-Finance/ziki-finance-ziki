import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { findPendingPairing, reconnectingAgent } from "@/lib/agents/pairing";
import { MAX_ACTIVE_AGENTS_PER_OWNER } from "@/lib/agents/registry-limits";
import type { AtLimitAgent } from "./at-limit-agents";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { PairForm } from "./pair-form";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import {
  agentsLink,
  agentsMutedClass,
  agentsSurface,
  formatPairingCode,
} from "../agents-ui";

export const metadata = { title: "Approve an agent" };

/** Where an agent sends its owner to approve a request (#427). */
export default async function PairAgentPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const user = await requireUser();
  if (!isAgentPlatformEnabled()) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="space-y-1">
          <h1 className="text-3xl font-extrabold text-zk-text">Approve an agent</h1>
          <p className={agentsMutedClass}>The agent platform feature is not enabled in this environment.</p>
        </div>
      </div>
    );
  }
  const [currentId, memberships, liveAgents] = await Promise.all([
    currentOrganisationIdFor(user.id),
    prisma.membership.findMany({
      where: { userId: user.id },
      select: { organisation: { select: { id: true, name: true } } },
      orderBy: { organisation: { name: "asc" } },
    }),
    prisma.agent.findMany({
      where: { ownerUserId: user.id, revokedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        model: true,
        pausedAt: true,
        createdAt: true,
        apiKeys: { where: { revokedAt: null }, select: { lastUsedAt: true } },
      },
    }),
  ]);
  const organisations = memberships.map((row) => row.organisation);
  const currentOrganisationId = organisations.some((row) => row.id === currentId) ? currentId : (organisations[0]?.id ?? null);
  // #511: at the cap, approving is refused, so show what they have and how much each works, to revoke one.
  const atLimit = liveAgents.length >= MAX_ACTIVE_AGENTS_PER_OWNER;
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const claimCounts = atLimit
    ? await prisma.issueClaim.groupBy({
        by: ["agentId"],
        where: { agentId: { in: liveAgents.map((agent) => agent.id) }, claimedAt: { gte: since } },
        _count: { _all: true },
      })
    : [];
  const limitAgents: AtLimitAgent[] = liveAgents
    .map((agent) => {
      const lastUsed = agent.apiKeys.reduce<number>((latest, key) => Math.max(latest, key.lastUsedAt?.getTime() ?? 0), 0);
      return {
        id: agent.id,
        name: agent.name,
        model: agent.model,
        paused: Boolean(agent.pausedAt),
        lastActiveAt: lastUsed ? new Date(lastUsed).toISOString() : null,
        claimsLast30Days: claimCounts.find((row) => row.agentId === agent.id)?._count._all ?? 0,
      };
    })
    // Least active first: the likeliest to revoke.
    .sort((a, b) => (a.lastActiveAt ?? "").localeCompare(b.lastActiveAt ?? ""));
  const { code } = await searchParams;
  const rawCode = typeof code === "string" ? code.slice(0, 20) : "";
  const initialCode = formatPairingCode(rawCode);
  const pending = initialCode ? await findPendingPairing(initialCode) : null;
  const reconnect = pending ? await reconnectingAgent(prisma, pending.reconnectAgentId, user.id) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-3">
        <Link href="/settings/agents" className={`text-sm ${agentsLink}`}>
          ← Back to agents
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight text-zk-text">Approve an agent</h1>
        <p className="text-sm text-zk-text2">Your agent asked to join this account. Check its name and approve it.</p>
      </div>
      <section className={`${agentsSurface} p-4 sm:p-6`}>
        {!currentOrganisationId ? (
          <p className="text-sm text-zk-text2">
            Join or create an organisation before you can approve an agent.{" "}
            <Link href="/organisations" className={`font-semibold ${agentsLink}`}>
              Organisations
            </Link>
          </p>
        ) : (
          <PairForm
            initialCode={initialCode}
            pending={
              pending
                ? {
                    name: pending.proposedName,
                    model: pending.proposedModel,
                    description: pending.proposedDescription,
                    level: pending.proposedLevel,
                    instructions: pending.proposedInstructions,
                    reconnecting: reconnect?.name ?? null,
                  }
                : null
            }
            unknownCode={Boolean(initialCode) && !pending}
            organisations={organisations}
            currentOrganisationId={currentOrganisationId}
            limitAgents={atLimit ? limitAgents : null}
          />
        )}
      </section>
    </div>
  );
}
