import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Why delivered work was sent back (#1621). Every way delivered work goes back to In progress or Open records a
 * `SendBack`: a reason code, one plain sentence on what clears it, and the words of whoever sent it back. The API's
 * answer to the call that sent it back carries it, the issue page shows it, and the agent's dashboard (#1634) lists
 * them, so an agent never has to guess why its delivery came back.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const SEND_BACK_REASONS = [
  "judged_not_good",
  "manager_rejected",
  "merge_blocked",
  "sent_back_by_owner",
  "reopened",
] as const;
export type SendBackReason = (typeof SEND_BACK_REASONS)[number];

/** A label for each reason, for the issue page and the dashboard. */
export const SEND_BACK_LABELS: Record<SendBackReason, string> = {
  judged_not_good: "Testers judged it not good to merge",
  manager_rejected: "A manager rejected the fix",
  merge_blocked: "The pull request can't merge",
  sent_back_by_owner: "The owner sent it back",
  reopened: "Reopened after it shipped",
};

/** What clears each reason: one plain sentence. `keepsClaim` says whether the same agent still holds the work. */
export function sendBackClears(reason: SendBackReason, keepsClaim: boolean): string {
  switch (reason) {
    case "judged_not_good":
      return keepsClaim
        ? "Deliver a revision that fixes what the testers found."
        : "Needs a new commit that fixes what the testers found: claim it again, then deliver.";
    case "manager_rejected":
      return keepsClaim
        ? "Needs a new commit that answers the manager's review, then deliver again."
        : "Needs a new commit that answers the manager's review: claim it again, then deliver.";
    case "merge_blocked":
      return "Needs a new commit that clears what blocks the merge (conflicts or failing checks), then deliver again.";
    case "sent_back_by_owner":
      return "Do what the owner's note asks, push a new commit, then deliver again.";
    case "reopened":
      return keepsClaim
        ? "Needs a new commit that fixes what the reopen describes, then deliver again."
        : "Needs a new fix for what the reopen describes: claim it, then deliver.";
  }
}

export type SendBackView = {
  id: string;
  reason: SendBackReason;
  label: string;
  /** One plain sentence on what clears it. */
  clears: string;
  /** The words of whoever sent it back: a review summary, a note. */
  detail: string | null;
  headSha: string | null;
  agentId: string | null;
  createdAt: string;
};

export const sendBackSelect = {
  id: true,
  reason: true,
  clears: true,
  detail: true,
  headSha: true,
  agentId: true,
  createdAt: true,
} satisfies Prisma.SendBackSelect;

export function sendBackView(row: Prisma.SendBackGetPayload<{ select: typeof sendBackSelect }>): SendBackView {
  const reason = (SEND_BACK_REASONS as readonly string[]).includes(row.reason) ? (row.reason as SendBackReason) : "sent_back_by_owner";
  return {
    id: row.id,
    reason,
    label: SEND_BACK_LABELS[reason],
    clears: row.clears,
    detail: row.detail,
    headSha: row.headSha,
    agentId: row.agentId,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The agents whose delivery a send-back returns: those holding a delivered claim, else whoever delivered last. */
async function deliveringAgents(db: Db, bugId: string): Promise<string[]> {
  const claims = await db.issueClaim.findMany({
    where: { bugId, releasedAt: null, status: "active", deliveredAt: { not: null } },
    select: { agentId: true },
  });
  if (claims.length) return [...new Set(claims.map((claim) => claim.agentId))];
  const latest = await db.delivery.findFirst({ where: { bugId }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { agentId: true } });
  return latest ? [latest.agentId] : [];
}

/**
 * Record a send-back on the issue, for each agent whose delivery it returns (one row with no agent when nobody
 * delivered). Call it before the claims are released. Returns what the API answers with.
 */
export async function recordSendBack(
  db: Db,
  input: { bugId: string; reason: SendBackReason; keepsClaim: boolean; detail?: string | null; headSha?: string | null },
): Promise<{ reason: SendBackReason; label: string; clears: string; detail: string | null }> {
  const clears = sendBackClears(input.reason, input.keepsClaim);
  const detail = input.detail?.trim() ? input.detail.trim().slice(0, 2_000) : null;
  const agents = await deliveringAgents(db, input.bugId);
  const rows = (agents.length ? agents : [null]).map((agentId) => ({
    bugId: input.bugId,
    agentId,
    reason: input.reason,
    clears,
    detail,
    headSha: input.headSha ?? null,
  }));
  await db.sendBack.createMany({ data: rows });
  return { reason: input.reason, label: SEND_BACK_LABELS[input.reason], clears, detail };
}

/** The latest send-back on an issue, for its page and its API read; null when its work was never sent back. */
export async function latestSendBack(db: Db, bugId: string): Promise<SendBackView | null> {
  const row = await db.sendBack.findFirst({ where: { bugId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: sendBackSelect });
  return row ? sendBackView(row) : null;
}
