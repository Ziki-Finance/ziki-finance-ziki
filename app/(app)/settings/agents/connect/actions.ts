"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { getSiteUrl } from "@/lib/site-url";
import { connectionOptions } from "@/lib/agents/connection-options";
import { startPairing, approvePairing, collectPairing } from "@/lib/agents/pairing";
import { consumePairingLimit } from "@/lib/agents/rate-limit";
import { agentBootstrapMessage } from "@/lib/agents/bootstrap-message";

export type StartConnectResult =
  | { ok: true; agentId: string; prefix: string; name: string; setupText: string }
  | { ok: false; error: string };

export async function loadConnections(project?: string) {
  const user = await requireUser();
  return connectionOptions(user.id, project);
}

export async function startAgentConnectAction(data: FormData): Promise<StartConnectResult> {
  if (!isAgentPlatformEnabled()) return { ok: false, error: "The agent platform is turned off on this site." };
  const user = await requireUser();
  if (await consumePairingLimit("approve", user.id)) return { ok: false, error: "Too many attempts. Try again later." };
  const selected = String(data.get("agentId") ?? "");
  const organisationId = String(data.get("organisationId") ?? "");
  const projectId = String(data.get("projectId") ?? "");
  if (!selected || !organisationId || !projectId) return { ok: false, error: "Choose an agent and project." };
  const organisation = await prisma.organisation.findUnique({ where: { id: organisationId }, select: { name: true } });
  const pairing = await startPairing({ name: selected === "new" ? data.get("name") : "Connect agent" });
  if (!pairing.ok) return pairing;
  const approved = await approvePairing(user, pairing.userCode, new Date(), organisationId, undefined, undefined, undefined, undefined, {
    agentId: selected === "new" ? null : selected, projectId, allowJoin: data.get("allowJoin") === "yes",
  });
  if (!approved.ok) return approved;
  const result = await collectPairing(pairing.deviceCode);
  if (result.status !== "issued") return { ok: false, error: "Could not finish connecting. Choose your agent and retry." };
  revalidatePath("/agents/mine");
  return {
    ok: true, agentId: result.key.agentId, name: result.key.name, prefix: result.key.prefix,
    setupText: agentBootstrapMessage({
      origin: getSiteUrl(), apiKey: result.key.rawKey, organisationName: organisation?.name, projectId,
    }),
  };
}

/** A key's last use is saved at most once a minute (lib/agents/require-agent.ts): a call that recent may not show. */
const LAST_USED_SLACK_MS = 60_000;

/**
 * Connect agent, step two: has this agent used its key yet? Only its owner can
 * ask. With `since` (when the person opened Connect), only a call from then on
 * counts, less the minute a last use can lag, so an agent connected long ago
 * doesn't look freshly connected. Once connected it also gives the agent's
 * username, so the page can go straight on to the agent's own page.
 */
export async function checkAgentConnectedAction(
  agentId: string,
  since?: string,
  prefix?: string,
): Promise<{ connected: false } | { connected: true; username: string }> {
  const user = await requireUser();
  const from = since ? new Date(Date.parse(since) - LAST_USED_SLACK_MS) : null;
  const key = await prisma.agentApiKey.findFirst({
    where: {
      agent: { id: agentId, ownerUserId: user.id, revokedAt: null },
      revokedAt: null, prefix,
      lastUsedAt: from && !Number.isNaN(from.getTime()) ? { gt: from } : { not: null },
    },
    select: { agent: { select: { username: true } } },
  });
  return key ? { connected: true, username: key.agent.username } : { connected: false };
}
