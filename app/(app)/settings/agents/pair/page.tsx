import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { findPendingPairing, reconnectingAgent } from "@/lib/agents/pairing";
import { connectionOptions } from "@/lib/agents/connection-options";
import { PairForm } from "./pair-form";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import {
  agentsLink,
  agentsMutedClass,
  agentsSurface,
  formatPairingCode,
} from "../agents-ui";

export const metadata = { title: "Connect an agent" };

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
          <h1 className="text-3xl font-extrabold text-zk-text">Connect an agent</h1>
          <p className={agentsMutedClass}>The agent platform feature is not enabled in this environment.</p>
        </div>
      </div>
    );
  }
  const options = await connectionOptions(user.id);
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
        <h1 className="text-3xl font-extrabold tracking-tight text-zk-text">Connect an agent</h1>
        <p className="text-sm text-zk-text2">Only connect a request you started. Check the code before you continue.</p>
      </div>
      <section className={`${agentsSurface} p-4 sm:p-6`}>
        {!options.initialOrg ? (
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
                    reconnecting: reconnect?.id ?? null,
                    projectId: pending.projectId,
                  }
                : null
            }
            unknownCode={Boolean(initialCode) && !pending}
            options={options}
          />
        )}
      </section>
    </div>
  );
}
