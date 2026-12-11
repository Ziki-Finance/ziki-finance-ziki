import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { optionalUser } from "@/lib/auth-helpers";
import { feedbackStatusOf, type FeedbackStatus } from "@/lib/public-submission-status";

/**
 * Public feedback on the portal (#one-ticket): tickets filed from the public form (`source: "public"`), shown as
 * feedback: waiting for review while in Feedback, then as the ticket it is.
 */
export const feedbackTicketSelect = {
  number: true, title: true, summary: true, description: true,
  status: true, substatus: true, closeReason: true, reviewVerificationsNeeded: true, createdAt: true, updatedAt: true,
  reporter: { select: { name: true } },
  publicSubmission: { select: { user: { select: { name: true } } } },
  type: { select: { name: true } },
  project: { select: { name: true, slug: true, visibility: true, organisation: { select: { name: true, slug: true } } } },
  _count: { select: { reviews: { where: { decision: "verify" } } } },
} satisfies Prisma.BugSelect;

type FeedbackTicketRow = Prisma.BugGetPayload<{ select: typeof feedbackTicketSelect }>;

/** A feedback ticket as the portal shows it: its feedback status, and the ticket once it is past Feedback. */
export type FeedbackIdea = Omit<FeedbackTicketRow, "status" | "substatus" | "closeReason"> & {
  status: FeedbackStatus;
  /** Where review left it while in Feedback (`needs_review`, …), else null. */
  reviewState: string | null;
  issue: { number: number; status: FeedbackTicketRow["status"]; substatus: FeedbackTicketRow["substatus"]; updatedAt: Date } | null;
};

export function feedbackView(row: FeedbackTicketRow): FeedbackIdea {
  const { status, substatus, closeReason, ...rest } = row;
  const feedbackStatus = feedbackStatusOf({ status, closeReason });
  return {
    ...rest,
    status: feedbackStatus,
    reviewState: status === "feedback" ? substatus : null,
    issue: feedbackStatus === "converted" ? { number: row.number, status, substatus, updatedAt: row.updatedAt } : null,
  };
}

/** Only customer-submitted feedback on public projects is listed externally.
 * Private reports remain reachable through their private tracking links.
 * Review (#jev-review) is read here; this portal never reviews on a visitor's behalf.
 */
type FeedbackOptions = {
  projectSlug?: string; projectSlugs?: string[]; query?: string; number?: number; status?: string; skip?: number; take?: number;
};

function feedbackStatusWhere(status: string | undefined): Prisma.BugWhereInput {
  switch (status) {
    case "open": return { status: "feedback" };
    case "converted": return { status: { notIn: ["feedback", "closed"] } };
    case "rejected": return { status: "closed", closeReason: "rejected" };
    case "archived": return { status: "closed", NOT: { closeReason: "rejected" } };
    default: return {};
  }
}

async function feedbackWhere(orgSlug: string, options: FeedbackOptions): Promise<Prisma.BugWhereInput> {
  const user = await optionalUser();
  const visibleProject: Prisma.ProjectWhereInput = {
    archivedAt: null,
    ...(options.projectSlug ? { slug: options.projectSlug } : options.projectSlugs ? { slug: { in: options.projectSlugs } } : {}),
    ...(user?.role === "super_admin" ? {} : { OR: [
      { visibility: "public" },
      ...(user ? [
        { memberships: { some: { userId: user.id } } },
        { organisation: { memberships: { some: { userId: user.id } } } },
      ] : []),
    ] }),
  };
  return {
      source: "public", isDeleted: false, track: "product",
      ...feedbackStatusWhere(options.status),
      securityFinding: { is: null },
      organisation: { slug: orgSlug, archivedAt: null },
      project: visibleProject,
      ...(options.number !== undefined ? { number: options.number } : {}),
      ...(options.query ? { OR: [
        { title: { contains: options.query, mode: "insensitive" } },
        { summary: { contains: options.query, mode: "insensitive" } },
      ] } : {}),
  };
}
export async function listPublicFeedbackIdeas(orgSlug: string, options: FeedbackOptions = {}): Promise<FeedbackIdea[]> {
  const rows = await prisma.bug.findMany({
    where: await feedbackWhere(orgSlug, options),
    select: feedbackTicketSelect,
    orderBy: [{ createdAt: "desc" }, { number: "desc" }],
    skip: options.skip ?? 0,
    take: options.take ?? 50,
  });
  return rows.map(feedbackView);
}

export async function countPublicFeedbackIdeas(orgSlug: string, options: FeedbackOptions = {}): Promise<number> {
  return prisma.bug.count({ where: await feedbackWhere(orgSlug, options) });
}

export function feedbackSubmitterName(idea: Pick<FeedbackIdea, "reporter" | "publicSubmission">): string {
  const accountName = idea.publicSubmission?.user.name?.trim();
  if (accountName) return accountName;
  const name = idea.reporter.name?.trim();
  return name && !/ public reporter$/i.test(name) ? name : "Guest";
}
