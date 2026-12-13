import type { Prisma, PrismaClient } from "@prisma/client";
import { designFields, designReviewOf } from "@/lib/design-review";
import { feedSectionWhere, type FeedSection } from "@/lib/work-feed-sections";

/**
 * Approving many tickets from a Work Feed section (#1737). Approving is what it is on one ticket: in Delivered, Confirm;
 * in Todo, the thumbs up on the ticket's plan.
 */
export type ApprovalSection = Exclude<FeedSection, "active">;

/** A ticket you may approve. `seen` is what you would be approving, so one that changed since is left alone. */
export type ApprovableTicket = { id: string; number: number; seen: string };

/** How many tickets one request approves: the page sends the rest in turn. */
export const APPROVE_AT_ONCE = 20;

/** The section's tickets within `where` that wait for this person's approval. */
export async function approvableTickets(
  db: Pick<PrismaClient, "bug">,
  section: ApprovalSection,
  where: Prisma.BugWhereInput,
  userId: string,
): Promise<ApprovableTicket[]> {
  const inSection: Prisma.BugWhereInput = { AND: [where, feedSectionWhere(section)] };
  const orderBy = { number: "desc" } as const;
  if (section === "needs") {
    const rows = await db.bug.findMany({ where: inSection, orderBy, select: { id: true, number: true, substatus: true, pullRequestUrl: true } });
    return rows.map((row) => ({ id: row.id, number: row.number, seen: `${row.substatus} ${row.pullRequestUrl ?? ""}` }));
  }
  const rows = await db.bug.findMany({
    where: { AND: [inSection, { plans: { some: { discardedAt: null } } }] },
    orderBy,
    select: {
      id: true, number: true, status: true, jevResult: true,
      plans: {
        where: { discardedAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          versions: { orderBy: { number: "desc" }, take: 1, select: { ...designFields, designs: { select: { attachmentId: true } } } },
          approvals: { where: { userId }, select: { version: true } },
        },
      },
    },
  });
  return rows.flatMap((row) => {
    const plan = row.plans[0];
    const version = plan?.versions[0];
    // A plan decided by its design review has no thumbs up, and one whose current version you approved needs no other.
    if (!plan || !version || designReviewOf(row.jevResult, row.status, version) || plan.approvals.some((approval) => approval.version === version.number)) return [];
    return [{ id: row.id, number: row.number, seen: `${plan.id} ${version.number}` }];
  });
}
