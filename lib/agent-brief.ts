import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import type { Actor } from "@/lib/agents/registry";
import { agentForPerson } from "@/lib/messages";

/**
 * An agent's standing brief (#605): what its owner keeps on `Agent.instructions`,
 * returned by `GET /api/v1/agents/me`. Day-to-day words go in Messages (#messages).
 */

export const AGENT_INSTRUCTIONS_MAX = 4000;

/** Blank clears the brief. */
export const agentInstructionsSchema = z
  .object({ instructions: z.string().trim().max(AGENT_INSTRUCTIONS_MAX) })
  .strict();

export type AgentBriefResult = { ok: true } | { ok: false; error: string };

/** Only the owner sets the standing brief. */
export async function setAgentInstructions(actor: Actor, agentId: string, input: unknown): Promise<AgentBriefResult> {
  const parsed = agentInstructionsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Instructions must be ${AGENT_INSTRUCTIONS_MAX} characters or fewer.` };
  const writable = await agentForPerson(actor, agentId);
  if (!writable) return { ok: false, error: "That agent doesn't exist, or it isn't yours." };
  if (!writable.isOwner) return { ok: false, error: "Only the agent's owner can change its instructions." };
  if (writable.agent.revokedAt) return { ok: false, error: "That agent is revoked." };

  const instructions = parsed.data.instructions || null;
  await prisma.$transaction(async (tx) => {
    await tx.agent.update({ where: { id: agentId }, data: { instructions } });
    await audit(
      { agentId, organisationId: writable.agent.organisationId },
      "agent.instructions_changed",
      `agent:${agentId}`,
      { length: instructions?.length ?? 0 },
      { db: tx, actorUserId: actor.id },
    );
  });
  return { ok: true };
}

/** The standing brief, for `GET /api/v1/agents/me`. */
export async function readAgentInstructions(agentId: string): Promise<string | null> {
  const agent = await prisma.agent.findUnique({ where: { id: agentId }, select: { instructions: true } });
  return agent?.instructions ?? null;
}
