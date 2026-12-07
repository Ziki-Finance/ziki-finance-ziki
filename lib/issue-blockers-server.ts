import type { Prisma, Status, Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseIssueRef } from "@/lib/duplicates";
import { formatIssueNumber } from "@/lib/issue-number";
import { refOf, type ProjectRef } from "@/lib/project-paths";
import { wouldCreateBlockerCycle } from "@/lib/issue-blockers";

/**
 * Blocked-by links (#1629): an issue can wait on another issue in any project of its organisation, such as a Desktop
 * fix waiting on a Backend change. The link shows on both issues' pages, and nobody can claim the blocked issue until
 * every blocker is Live or Closed (`OPEN_TO_CLAIM_WHERE` and `claimIssue`, lib/agent-api/claims.ts). An owner or admin
 * links them from the issue page; a manager agent with `POST /api/v1/issues/{id}/blockers`.
 */

/** A blocker that no longer holds work up: it shipped (Live) or was stopped (Closed). */
export const CLEARED_BLOCKER_STATUSES: readonly Status[] = ["resolved", "closed"];

/** Issues with a blocker still open: what can't be claimed. */
export const HAS_OPEN_BLOCKER = {
  blockedBy: { some: { blockerBug: { isDeleted: false, status: { notIn: [...CLEARED_BLOCKER_STATUSES] } } } },
} satisfies Prisma.BugWhereInput;

export type BlockerIssue = {
  id: string;
  number: number;
  title: string;
  status: Status;
  substatus: Substatus;
  projectRef: ProjectRef;
  projectName: string;
};

const blockerIssueSelect = {
  id: true,
  number: true,
  title: true,
  status: true,
  substatus: true,
  project: { select: { name: true, slug: true, organisation: { select: { slug: true } } } },
} satisfies Prisma.BugSelect;

function toBlockerIssue(row: Prisma.BugGetPayload<{ select: typeof blockerIssueSelect }>): BlockerIssue {
  return { id: row.id, number: row.number, title: row.title, status: row.status, substatus: row.substatus, projectRef: refOf(row.project), projectName: row.project.name };
}

/** What an issue waits on, and what waits on it, for its page and its API read. */
export async function issueBlockers(bugId: string): Promise<{ blockedBy: BlockerIssue[]; blocking: BlockerIssue[] }> {
  const [blockedBy, blocking] = await Promise.all([
    prisma.issueBlocker.findMany({ where: { blockedBugId: bugId, blockerBug: { isDeleted: false } }, orderBy: { createdAt: "asc" }, select: { blockerBug: { select: blockerIssueSelect } } }),
    prisma.issueBlocker.findMany({ where: { blockerBugId: bugId, blockedBug: { isDeleted: false } }, orderBy: { createdAt: "asc" }, select: { blockedBug: { select: blockerIssueSelect } } }),
  ]);
  return { blockedBy: blockedBy.map((row) => toBlockerIssue(row.blockerBug)), blocking: blocking.map((row) => toBlockerIssue(row.blockedBug)) };
}

/** The blockers still holding an issue up (not Live, not Closed). */
export async function openBlockers(db: Prisma.TransactionClient | typeof prisma, bugId: string): Promise<{ id: string; number: number }[]> {
  const rows = await db.issueBlocker.findMany({
    where: { blockedBugId: bugId, blockerBug: { isDeleted: false, status: { notIn: [...CLEARED_BLOCKER_STATUSES] } } },
    select: { blockerBug: { select: { id: true, number: true } } },
  });
  return rows.map((row) => row.blockerBug);
}

export type BlockerChange = { ok: true; blocker?: BlockerIssue } | { ok: false; status: 400 | 404 | 409; error: string; message: string };

const fail = (status: 400 | 404 | 409, error: string, message: string): BlockerChange => ({ ok: false, status, error, message });

/** Link `blockerRef` (a number like #12, or an id) as a blocker of `blockedBugId`, in any project of the organisation. */
export async function linkBlocker(organisationId: string, blockedBugId: string, blockerRef: string, actorUserId: string): Promise<BlockerChange> {
  const ref = parseIssueRef(blockerRef ?? "");
  if (!ref) return fail(400, "invalid_request", "Enter an issue number, like #12.");
  const blocked = await prisma.bug.findFirst({ where: { id: blockedBugId, organisationId, isDeleted: false }, select: { id: true, number: true, projectId: true, project: { select: { name: true } } } });
  if (!blocked) return fail(404, "not_found", "This issue no longer exists or was deleted.");
  const blocker = await prisma.bug.findFirst({
    where: { organisationId, isDeleted: false, ...("number" in ref ? { number: ref.number } : { id: ref.id }) },
    select: { ...blockerIssueSelect, projectId: true },
  });
  if (!blocker) return fail(404, "not_found", "That issue doesn't exist in this organisation or was deleted.");
  if (blocker.id === blocked.id) return fail(409, "self_blocker", "An issue can't block itself.");
  const existing = await prisma.issueBlocker.findUnique({ where: { blockedBugId_blockerBugId: { blockedBugId: blocked.id, blockerBugId: blocker.id } }, select: { id: true } });
  if (existing) return { ok: true, blocker: toBlockerIssue(blocker) };
  // Across every project: a cycle through another project would hold both issues forever.
  const cycle = await wouldCreateBlockerCycle(blocked.id, blocker.id, async (issueIds) => {
    const edges = await prisma.issueBlocker.findMany({ where: { blockedBugId: { in: issueIds } }, select: { blockerBugId: true } });
    return edges.map((edge) => edge.blockerBugId);
  });
  if (cycle) return fail(409, "blocker_cycle", "That link would create a blocker cycle. Choose an issue that does not depend on this one.");

  // Another project's issue is named with its project, so the history reads plainly on both pages.
  const sameProject = blocker.projectId === blocked.projectId;
  const named = (issue: { number: number }, project: string) => `${formatIssueNumber(issue.number)}${sameProject ? "" : ` (${project})`}`;
  await prisma.$transaction(async (tx) => {
    await tx.issueBlocker.create({ data: { blockedBugId: blocked.id, blockerBugId: blocker.id } });
    await tx.bugActivity.createMany({ data: [
      { bugId: blocked.id, actorId: actorUserId, type: "blocker_changed", summary: `marked ${formatIssueNumber(blocked.number)} as blocked by ${named(blocker, blocker.project.name)}`, metadata: { field: "blockedBy", blockerId: blocker.id, blockerNumber: blocker.number } },
      { bugId: blocker.id, actorId: actorUserId, type: "blocker_changed", summary: `marked ${formatIssueNumber(blocker.number)} as blocking ${named(blocked, blocked.project.name)}`, metadata: { field: "blocking", blockedId: blocked.id, blockedNumber: blocked.number } },
    ] });
  });
  return { ok: true, blocker: toBlockerIssue(blocker) };
}

/** Remove the link; removing one that isn't there is fine. `blockerRef` is a number or an id. */
export async function unlinkBlocker(organisationId: string, blockedBugId: string, blockerRef: string, actorUserId: string): Promise<BlockerChange> {
  const ref = parseIssueRef(blockerRef ?? "");
  if (!ref) return fail(400, "invalid_request", "Enter an issue number, like #12.");
  const pair = await prisma.issueBlocker.findFirst({
    where: {
      blockedBugId,
      blockedBug: { organisationId },
      blockerBug: { organisationId, ...("number" in ref ? { number: ref.number } : { id: ref.id }) },
    },
    select: { blockerBugId: true, blockedBug: { select: { id: true, number: true } }, blockerBug: { select: { id: true, number: true } } },
  });
  if (!pair) return { ok: true };
  await prisma.$transaction(async (tx) => {
    await tx.issueBlocker.deleteMany({ where: { blockedBugId, blockerBugId: pair.blockerBugId } });
    await tx.bugActivity.createMany({ data: [
      { bugId: blockedBugId, actorId: actorUserId, type: "blocker_changed", summary: `cleared the blocker link to ${formatIssueNumber(pair.blockerBug.number)}`, metadata: { field: "blockedBy", blockerId: pair.blockerBugId } },
      { bugId: pair.blockerBugId, actorId: actorUserId, type: "blocker_changed", summary: `cleared the link blocking ${formatIssueNumber(pair.blockedBug.number)}`, metadata: { field: "blocking", blockedId: blockedBugId } },
    ] });
  });
  return { ok: true };
}
