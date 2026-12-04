import { reviewerConflict, type ReviewedBug } from "@/lib/agents/independence";
import type { AgentLevel } from "@prisma/client";

/** A judgement, with its agent's activations (`activeLevels`): its class is the one in the issue's organisation (#user-agents). */
export type CountableVerdict = {
  headSha?: string | null;
  onBehalfOfUserId: string;
  /** #792: the class the agent had when it judged, stored with the verdict. */
  weightClass: string;
  agent: { id: string; ownerUserId: string; activations: { organisationId: string; level: AgentLevel }[] };
};

/**
 * What a good-to-merge (or not) verdict counts toward `verdictsNeeded`
 * (#owner-agents): a manager or merger agent's 2, a working agent's 1. A
 * person counts once per class, so one owner with a manager agent and a
 * working agent can give 3.
 */
export const MANAGER_VERDICT_WEIGHT = 2;

/** The class a judgement counts in: a manager or merger agent's, or a working agent's. */
export type VerdictClass = "manager" | "working";

export function verdictClass(level: string | null | undefined): VerdictClass {
  return level === "manager" || level === "merger" ? "manager" : "working";
}

export type VerdictClaim = { agentId: string; agent: { ownerUserId: string } } | null;

type ClaimRow = { status: string; claimedAt?: Date | null; releasedAt: Date | null; deliveredAt?: Date | null };

/**
 * The claim the fix was delivered under (#432, #claims). Several agents may
 * hold an issue: of its live claims, the one that delivered last (the linked
 * work is its delivery), else the longest-standing. With none live, once a pull
 * request is linked, the last claim let go after delivery: a delivered fix stays
 * where it got to when its agent lets go (#one-status), so its testing, review,
 * merge and credit still follow that claim. Pass claims with `claimedAt` and
 * `deliveredAt` selected.
 */
export function deliveredClaim<C extends ClaimRow>(bug: { pullRequestUrl: string | null; claims: readonly C[] }): C | null {
  const live = bug.claims.filter((c) => c.status === "active" && !c.releasedAt);
  if (live.length) {
    const delivered = live.filter((c) => c.deliveredAt).sort((a, b) => b.deliveredAt!.getTime() - a.deliveredAt!.getTime());
    return delivered[0] ?? [...live].sort((a, b) => (a.claimedAt?.getTime() ?? 0) - (b.claimedAt?.getTime() ?? 0))[0];
  }
  if (!bug.pullRequestUrl) return null;
  const released = bug.claims
    .filter((c) => c.status === "released" && c.claimedAt && c.releasedAt)
    .sort((a, b) => b.releasedAt!.getTime() - a.releasedAt!.getTime());
  return released[0] ?? null;
}

/**
 * The verdicts that count toward a fix (#434, #owner-agents), and their
 * weight: one per person per class (a manager or merger agent's counts
 * `MANAGER_VERDICT_WEIGHT`, a working agent's 1), never from a working agent
 * holding the claim, which can't judge its own work (a manager or merger agent can). The owner's other agents count:
 * nothing is gated to other people. The merge gate and the merge queue both
 * use this, so a fix the queue lists as ready is one the gate accepts. Pass
 * only verdicts on the linked pull request (#526), oldest first: the last
 * counted one names the commit that may merge (#489). `reviewers` are the
 * people, once each, for the reviewer points.
 */
export function countedMergeVerdicts(
  verdicts: readonly CountableVerdict[],
  claim: VerdictClaim,
  reviewed: ReviewedBug,
  organisationId: string,
  fallbackHeadSha: string | null = null,
): { reviewers: string[]; weight: number; acceptedHeadSha: string | null } {
  const seen = new Set<string>();
  const reviewers: string[] = [];
  let weight = 0;
  let acceptedHeadSha = fallbackHeadSha;
  for (const verdict of verdicts) {
    const kind = verdictClass(verdict.weightClass);
    // #manager-self-judge: a manager or merger agent may judge its own work; a working agent may not.
    if (kind !== "manager") {
      if (claim && verdict.agent.id === claim.agentId) continue;
      if (reviewerConflict({ id: verdict.agent.id, ownerUserId: verdict.agent.ownerUserId }, reviewed)) continue;
    }
    const key = `${verdict.onBehalfOfUserId}:${kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    weight += kind === "manager" ? MANAGER_VERDICT_WEIGHT : 1;
    if (!reviewers.includes(verdict.onBehalfOfUserId)) reviewers.push(verdict.onBehalfOfUserId);
    if (verdict.headSha) acceptedHeadSha = verdict.headSha;
  }
  return { reviewers, weight, acceptedHeadSha };
}
