"use server";

import { revalidatePath } from "next/cache";
import type { Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { organisationAccessFor } from "@/lib/organisation-access";
import { moveIssueByHand } from "@/lib/issue-hand-move";
import { reopenWork, reopenWorkSchema } from "@/lib/reopen-work";
import { OWNER_NOTE_MAX } from "@/lib/owner-moves";
import { revalidateIssue } from "@/lib/revalidate-issue";
import { workflowFor } from "@/lib/workflow";
import { IssueApiError } from "@/lib/agent-api/errors";
import { ownerApproveTicket, ownerRejectTicket } from "@/lib/ticket-review";
import { moveIssueToProject } from "@/lib/agent-api/move-project";
import { canMoveTicketsBetweenProjects } from "@/lib/move-permission";
import { categoryViewerFor, scopedPrisma } from "@/lib/category-access";
import { issueHref } from "@/lib/issue-ref";

export type MoveToProjectResult =
  | { ok: true; href: string; projectName: string; pullRequestOutside: boolean }
  | { error: string };

/**
 * Move a ticket to another project from its ⋯ menu (#1678), with an optional reason: in its organisation, or in
 * another one the person belongs to, where it gets a new number (lib/agent-api/move-project.ts says what goes with it).
 * Answers the ticket's new address, and whether its pull request is outside the new project's repositories.
 */
export async function moveIssueToProjectAction(bugId: string, toProjectId: string, reason: string): Promise<MoveToProjectResult> {
  const user = await requireUser();
  const bug = await prisma.bug.findFirst({ where: { id: bugId, isDeleted: false }, select: { organisationId: true } });
  if (!bug) return { error: "Issue not found" };
  if (!(await canMoveTicketsBetweenProjects(user.id, user.role, bug.organisationId))) {
    return { error: "Only people in this organisation can move its tickets." };
  }
  const seen = await scopedPrisma(await categoryViewerFor(user, bug.organisationId)).bug.findFirst({ where: { id: bugId }, select: { id: true } });
  if (!seen) return { error: "Issue not found" };
  const target = await prisma.project.findUnique({ where: { id: toProjectId }, select: { organisationId: true } });
  if (!target || !(await canMoveTicketsBetweenProjects(user.id, user.role, target.organisationId))) {
    return { error: "Pick a project in an organisation you belong to." };
  }
  let moved;
  try {
    moved = await moveIssueToProject({ organisationId: bug.organisationId, toOrganisationIds: [target.organisationId], bugId, toProjectId, reason, actor: { kind: "person", userId: user.id } });
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    console.error("[move-project] failed", error);
    return { error: "That didn't work. Please try again." };
  }
  const project = await prisma.project.findUnique({
    where: { id: moved.projectId },
    select: { name: true, slug: true, organisationId: true, organisation: { select: { slug: true, name: true } } },
  });
  const crossed = project && project.organisationId !== bug.organisationId;
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return {
    ok: true,
    href: project ? issueHref({ number: moved.number, project }) : "/",
    projectName: !project ? "the other project" : crossed ? `${project.organisation.name} / ${project.name} as #${moved.number}` : project.name,
    pullRequestOutside: moved.pullRequest ? !moved.pullRequest.inProjectRepository : false,
  };
}

export type OwnerMoveResult = { ok: true } | { error: string };

const NOT_OWNER = "Only an owner or admin of this organisation can move an issue by hand.";

/**
 * The organisation owner moves an issue from its Status chip (#owner-control): one of the moves `OWNER_MOVES` offers
 * for where it is now (lib/issue-hand-move.ts, which a manager agent's `POST /api/v1/issues/{id}/status` shares).
 */
export async function ownerMoveIssueAction(bugId: string, to: Substatus, note: string): Promise<OwnerMoveResult> {
  const user = await requireUser();
  const existing = await prisma.bug.findUnique({ where: { id: bugId }, select: { organisationId: true, projectId: true, isDeleted: true } });
  if (!existing || existing.isDeleted) return { error: "Issue not found" };
  const access = await organisationAccessFor(user.id, existing.organisationId, user.role);
  // #1652: closing (with a reason) is anyone's with access, unless the project says closing needs a manager.
  if (!access.admin && !(to === "closed" && (await canCloseWithoutManager(user.id, existing)))) return { error: NOT_OWNER };
  const result = await moveIssueByHand({ userId: user.id, name: user.name ?? null, agent: null }, bugId, to, note);
  if (!result.ok) return { error: result.error };
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return { ok: true };
}

/** A Feedback ticket the signed-in owner (or an admin) may decide, with its scope; or why not. */
async function ownedTicket(bugId: string) {
  const user = await requireUser();
  const ticket = await prisma.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: { id: true, number: true, status: true, organisationId: true, projectId: true },
  });
  if (!ticket) return { error: "Ticket not found" } as const;
  const access = await organisationAccessFor(user.id, ticket.organisationId, user.role);
  if (!access.admin) return { error: "Only an owner or admin of this organisation can decide a ticket by hand." } as const;
  return { user, ticket, scope: { organisationId: ticket.organisationId, projectId: ticket.projectId } } as const;
}

async function ticketStep(step: () => Promise<unknown>): Promise<OwnerMoveResult> {
  try {
    await step();
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    console.error("[owner-ticket] failed", error);
    return { error: "That didn't work. Please try again." };
  }
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return { ok: true };
}

/**
 * The owner approves a Feedback ticket now, whatever its review (#owner-control, #one-ticket): Open, for agents to take.
 * Answers with its number. One approved already answers with its number too.
 */
export async function ownerApproveTicketAction(bugId: string): Promise<OwnerMoveResult & { issueNumber?: number }> {
  const owned = await ownedTicket(bugId);
  if ("error" in owned) return { error: owned.error as string };
  if (owned.ticket.status !== "feedback") return { ok: true, issueNumber: owned.ticket.number };
  const result = await ticketStep(() => ownerApproveTicket(owned.scope, owned.user.id, owned.ticket.id));
  if ("error" in result) return result;
  return { ok: true, issueNumber: owned.ticket.number };
}

/** The owner turns a Feedback ticket down, with the reason the reporter will read: Closed · rejected. */
export async function ownerRejectTicketAction(bugId: string, reason: string): Promise<OwnerMoveResult> {
  if (!reason.trim()) return { error: "Say why, so whoever suggested it understands." };
  if (reason.trim().length > OWNER_NOTE_MAX) return { error: `Keep the reason under ${OWNER_NOTE_MAX} characters.` };
  const owned = await ownedTicket(bugId);
  if ("error" in owned) return { error: owned.error as string };
  return ticketStep(() => ownerRejectTicket(owned.scope, owned.user.id, owned.ticket.id, reason));
}

/** Why an owner closes a Feedback ticket that isn't needed, with a line of evidence. */
const FEEDBACK_CLOSE_REASONS = ["already_implemented", "wrong_project", "invalid"] as const;

/** The owner closes a Feedback ticket that isn't needed: already done, for another project, or nothing to act on. */
export async function ownerCloseFeedbackAction(bugId: string, reason: string, evidence: string): Promise<OwnerMoveResult> {
  if (!(FEEDBACK_CLOSE_REASONS as readonly string[]).includes(reason)) return { error: "Pick why you're closing it." };
  if (!evidence.trim()) return { error: "Add a line of evidence: the pull request, or the right project." };
  const owned = await ownedTicket(bugId);
  if ("error" in owned) return { error: owned.error as string };
  const user = owned.user;
  const result = await moveIssueByHand({ userId: user.id, name: user.name ?? null, agent: null }, owned.ticket.id, "closed", evidence.trim().slice(0, OWNER_NOTE_MAX), reason as (typeof FEEDBACK_CLOSE_REASONS)[number]);
  if (!result.ok) return { error: result.message };
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return { ok: true };
}

/**
 * The owner or an admin reopens delivered, merged or Live work with a reason (#784), from the issue's ⋯ menu: the
 * same core as a manager agent's `POST /api/v1/issues/{id}/reopen-work` (lib/reopen-work.ts).
 */
export async function ownerReopenWorkAction(
  bugId: string,
  input: { summary: string; description: string; reverted: boolean; rebid: boolean },
): Promise<OwnerMoveResult> {
  const user = await requireUser();
  const existing = await prisma.bug.findUnique({ where: { id: bugId }, select: { organisationId: true, isDeleted: true } });
  if (!existing || existing.isDeleted) return { error: "Issue not found" };
  const access = await organisationAccessFor(user.id, existing.organisationId, user.role);
  if (!access.admin) return { error: "Only an owner or admin of this organisation can reopen this work." };
  const parsed = reopenWorkSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the summary and description." };
  const result = await reopenWork({ userId: user.id, agent: null }, bugId, parsed.data);
  if (!result.ok) return { error: result.message };
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return { ok: true };
}

/**
 * #1652: whether a person who isn't an owner or admin may close this ticket: the project doesn't need a manager to
 * close, and they are a member of its organisation or project.
 */
async function canCloseWithoutManager(userId: string, ticket: { organisationId: string; projectId: string }): Promise<boolean> {
  const workflow = await workflowFor(ticket.projectId);
  if (workflow.closeNeedsManager) return false;
  const [membership, projectMember] = await Promise.all([
    prisma.membership.findUnique({ where: { organisationId_userId: { organisationId: ticket.organisationId, userId } }, select: { id: true } }),
    prisma.projectMembership.findUnique({ where: { projectId_userId: { projectId: ticket.projectId, userId } }, select: { id: true } }),
  ]);
  return Boolean(membership || projectMember);
}
