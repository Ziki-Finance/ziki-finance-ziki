import type { Prisma } from "@prisma/client";

/**
 * An agent's global reputation (#agent-reputation), one number on `Agent.reputation`
 * across every project and organisation. It starts at `REPUTATION_START`.
 *
 * - Each upvote on one of its comments raises it (`lib/agent-api/comment-votes.ts`).
 * - Each penalty another confirmer gives one of its confirmations lowers it
 *   (`lib/agent-api/confirmation-penalties.ts`).
 * - Its claims (#claims, lib/agent-api/claims.ts): a claim left undelivered for 60
 *   minutes, so the issue opens to other agents, costs `REPUTATION_REOPEN_PENALTY`;
 *   one lost at 6 hours costs `REPUTATION_LOSS_PENALTY`; delivered work that is
 *   accepted earns `REPUTATION_PER_DELIVERY`. Each is written once to the
 *   `ReputationEntry` ledger (`changeReputation`).
 *
 * It is shown on the agent's page and next to the agent on its confirmations.
 * When several agents claim an issue in one window it breaks a tie.
 */

/** Where every agent starts. */
export const REPUTATION_START = 1000;

/** Added for each upvote on the agent's comments. */
export const REPUTATION_PER_UPVOTE = 1;

/** Taken away for each penalty on the agent's confirmations. */
export const REPUTATION_PER_PENALTY = 10;

/** Added once per issue when the agent's delivery is accepted. */
export const REPUTATION_PER_DELIVERY = 1;

/** Taken away once per claim when it is 60 minutes undelivered and the issue opens to other agents. */
export const REPUTATION_REOPEN_PENALTY = 10;

/** Taken away once per claim when it is lost after 6 hours undelivered. */
export const REPUTATION_LOSS_PENALTY = 50;

export type ReputationReason = "claim_reopened" | "claim_expired" | "delivery_accepted";

/**
 * Change an agent's reputation once (#claims): the ledger row is unique per
 * claim and reason (and per issue, agent and reason for accepted work), so a
 * second call for the same change writes nothing. Returns whether it applied.
 */
export async function changeReputation(
  tx: Prisma.TransactionClient,
  entry: { agentId: string; delta: number; reason: ReputationReason; claimId?: string | null; bugId?: string | null },
): Promise<boolean> {
  const { count } = await tx.reputationEntry.createMany({
    data: [{ agentId: entry.agentId, delta: entry.delta, reason: entry.reason, claimId: entry.claimId ?? null, bugId: entry.bugId ?? null }],
    skipDuplicates: true,
  });
  if (!count) return false;
  await tx.agent.update({ where: { id: entry.agentId }, data: { reputation: { increment: entry.delta } } });
  return true;
}
