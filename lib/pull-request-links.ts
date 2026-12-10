import type { Prisma, PrismaClient, PullRequestLinkState } from "@prisma/client";

/**
 * A ticket's pull request links over time (#1671). `Bug.pullRequestUrl` is the current link; the database trigger
 * from migration 20270509000000_pull_request_link_history records every change to it in `IssuePullRequestLink`:
 * the link it replaced becomes `superseded`, one removed becomes `abandoned`, and the new one is `current`.
 *
 * Code that changes the link says how and who first, in the same transaction, with `withPullRequestLinkContext`.
 * A change made without it is still recorded, as `via: "other"`.
 */

type Db = PrismaClient | Prisma.TransactionClient;

/** How a link was added or ended. */
export type PullRequestLinkVia =
  | "delivery"
  | "link"
  | "repair"
  | "person"
  | "force_merge"
  | "abandon"
  | "judged_not_good"
  | "taken_back"
  | "github_closed"
  | "github_reopened";

export type PullRequestLinkContext = {
  via: PullRequestLinkVia;
  /** Why it changed: shown in the ticket's earlier pull requests. */
  reason?: string | null;
  /** The person behind it (an agent's owner, or the person in the web app). */
  userId?: string | null;
  agentId?: string | null;
};

/**
 * Say how and who before changing `Bug.pullRequestUrl` in this transaction (the settings last until it commits).
 * Pass the transaction client: outside one, the settings would not reach the update.
 */
export async function withPullRequestLinkContext(tx: Db, context: PullRequestLinkContext): Promise<void> {
  if (!("$executeRaw" in tx) || typeof tx.$executeRaw !== "function") return;
  await tx.$executeRaw`SELECT
    set_config('ziki.pr_link_via', ${context.via}, true),
    set_config('ziki.pr_link_reason', ${context.reason?.slice(0, 500) ?? ""}, true),
    set_config('ziki.actor_user_id', ${context.userId ?? ""}, true),
    set_config('ziki.actor_agent_id', ${context.agentId ?? ""}, true)`;
}

export type PullRequestLinkView = {
  id: string;
  url: string;
  headSha: string | null;
  state: PullRequestLinkState;
  via: string;
  addedAt: Date;
  addedBy: { userName: string | null; agentName: string | null };
  endedAt: Date | null;
  endedVia: string | null;
  endedReason: string | null;
  endedBy: { userName: string | null; agentName: string | null };
};

/** Every pull request link of the ticket, the current one first, then the others newest first. */
export async function pullRequestLinksFor(db: Db, bugId: string): Promise<PullRequestLinkView[]> {
  const rows = await db.issuePullRequestLink.findMany({
    where: { bugId },
    orderBy: [{ addedAt: "desc" }, { id: "desc" }],
    select: {
      id: true, url: true, headSha: true, state: true, via: true, addedAt: true, endedAt: true, endedVia: true, endedReason: true,
      addedByUser: { select: { name: true } },
      addedByAgent: { select: { name: true } },
      endedByUser: { select: { name: true } },
      endedByAgent: { select: { name: true } },
    },
  });
  const views = rows.map((row) => ({
    id: row.id,
    url: row.url,
    headSha: row.headSha,
    state: row.state,
    via: row.via,
    addedAt: row.addedAt,
    addedBy: { userName: row.addedByUser?.name ?? null, agentName: row.addedByAgent?.name ?? null },
    endedAt: row.endedAt,
    endedVia: row.endedVia,
    endedReason: row.endedReason,
    endedBy: { userName: row.endedByUser?.name ?? null, agentName: row.endedByAgent?.name ?? null },
  }));
  return [...views.filter((link) => link.state === "current"), ...views.filter((link) => link.state !== "current")];
}

/** The API shape of one link (`GET /api/v1/issues/{id}/pull-requests`). */
export function pullRequestLinkJson(link: PullRequestLinkView) {
  return {
    id: link.id,
    url: link.url,
    headSha: link.headSha,
    state: link.state,
    via: link.via,
    addedAt: link.addedAt.toISOString(),
    addedBy: link.addedBy,
    endedAt: link.endedAt?.toISOString() ?? null,
    endedVia: link.endedVia,
    endedReason: link.endedReason,
    endedBy: link.endedBy,
  };
}
