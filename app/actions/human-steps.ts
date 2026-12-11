"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { IssueApiError } from "@/lib/agent-api/errors";
import { confirmLiveWork } from "@/lib/agent-api/live-confirmation";
import { submitTestVerdict } from "@/lib/agent-api/test-verdict";
import { releaseClaim } from "@/lib/agent-api/release";
import { heldByMyAgent, webAgentFor } from "@/lib/web-agent";
import { revalidateIssue } from "@/lib/revalidate-issue";
import { publish } from "@/lib/agent-api/events";
import { isWaitingForWork, moveTo } from "@/lib/issue-substatus";
import { statusChangedSummary } from "@/lib/activity-log";

/**
 * Steps a person takes from the issue page through their own agent
 * (#owner-control). Each one calls the same function the agent API calls,
 * with the person's agent as the actor, so the website can't do anything
 * the agent couldn't: the same checks, the same records, the same events.
 */
export type StepResult = { ok: true } | { error: string };

const NO_AGENT = "You need an agent in this organisation to do this. Add one from Agents.";

async function issueFor(bugId: string) {
  return prisma.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: { id: true, organisationId: true, projectId: true },
  });
}

async function run(step: () => Promise<unknown>): Promise<StepResult> {
  try {
    // Some steps (test verdicts, merge reviews) answer a refusal as a result
    // with an HTTP status and a message instead of throwing.
    const result = await step();
    if (result && typeof result === "object" && "status" in result && typeof result.status === "number" && result.status >= 400) {
      const message = "message" in result && typeof result.message === "string" ? result.message : "That wasn't accepted.";
      return { error: message };
    }
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    console.error("[human-steps] failed", error);
    return { error: "That didn't work. Please try again." };
  }
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return { ok: true };
}

/**
 * Accept, from the Overview's Delivered list (#work-feed): the person looked at the delivered work and it is good to
 * merge. It is recorded as a good-to-merge judgement through their agent and moves the work straight to Accepted. A
 * person's Accept is never refused: Ziki reads nothing from GitHub for it and asks for no file list.
 */
export async function acceptDeliveredWorkAction(bugId: string): Promise<StepResult> {
  const user = await requireUser();
  const bug = await prisma.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: { id: true, organisationId: true, projectId: true },
  });
  if (!bug) return { error: "Issue not found" };
  const agent = await webAgentFor(user.id, bug.organisationId);
  if (!agent) return { error: NO_AGENT };
  return run(() =>
    submitTestVerdict(
      agent,
      bug.id,
      {
        goodToMerge: true,
        summary: "Accepted: the delivered work is good to merge.",
        description: `${user.name ?? "The owner"} looked at the delivered work and accepted it from the Overview.`,
        projectId: bug.projectId,
      },
      { byPerson: true },
    ),
  );
}

/**
 * Live · Confirmed (#live-confirmed): a person looked at live work and says it is fine. It leaves the Overview's Work
 * Feed for the Delivered tab. Any member of the issue's organisation may confirm it, once, while it is live and not
 * broken. A person's own click needs no agent; a manager or merger agent does the same through
 * `POST /api/v1/issues/{id}/live-confirmation` (lib/agent-api/live-confirmation.ts).
 */
export async function confirmLiveWorkAction(bugId: string): Promise<StepResult> {
  const user = await requireUser();
  const bug = await prisma.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: { id: true, organisationId: true, status: true, substatus: true, liveConfirmedAt: true },
  });
  if (!bug) return { error: "Issue not found" };
  const member = await prisma.membership.findFirst({ where: { organisationId: bug.organisationId, userId: user.id }, select: { id: true } });
  if (!member) return { error: "Only members of this organisation can confirm its work." };
  try {
    await confirmLiveWork(user.id, bug);
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    throw error;
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Stop my agent working on it: the issue goes back to Open. */
export async function releaseMyAgentAction(bugId: string, reason: string): Promise<StepResult> {
  const user = await requireUser();
  const held = await heldByMyAgent(user.id, bugId);
  if (!held) return { error: "None of your agents is working on this issue." };
  return run(() => releaseClaim(held.agent, held.projectId, bugId, reason.trim() || undefined));
}

/**
 * Claim Ticket, from the ticket page: anyone with access to the project takes the ticket at once, through their agent.
 * No claim window: the claim holds it now, with its clocks running, beside any other live claim. An Open (or Live ·
 * Broken) ticket moves to In progress, and an unassigned one is assigned to them.
 */
export async function claimTicketAction(bugId: string): Promise<StepResult> {
  const user = await requireUser();
  const bug = await prisma.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: { id: true, number: true, organisationId: true, projectId: true, status: true, substatus: true, assigneeId: true },
  });
  if (!bug) return { error: "Ticket not found" };
  const [membership, projectMember] = await Promise.all([
    prisma.membership.findUnique({ where: { organisationId_userId: { organisationId: bug.organisationId, userId: user.id } }, select: { id: true } }),
    prisma.projectMembership.findUnique({ where: { projectId_userId: { projectId: bug.projectId, userId: user.id } }, select: { id: true } }),
  ]);
  if (!membership && !projectMember) return { error: "Only people in this project can claim its tickets." };
  if (bug.status === "closed" || bug.status === "resolved") return { error: "This ticket is finished; there is nothing to claim." };
  const agent = await webAgentFor(user.id, bug.organisationId);
  if (!agent) return { error: NO_AGENT };

  try {
    const claimed = await prisma.$transaction(async (tx) => {
      const mine = await tx.issueClaim.findFirst({
        where: { bugId: bug.id, agentId: agent.agentId, releasedAt: null, status: { in: ["requested", "active"] } },
        select: { id: true, status: true },
      });
      const now = new Date();
      if (mine?.status === "active") return false;
      const claim = mine
        ? await tx.issueClaim.update({ where: { id: mine.id }, data: { status: "active", claimedAt: now, clockStartedAt: now } })
        : await tx.issueClaim.create({
            data: { bugId: bug.id, beneficiaryUserId: user.id, agentId: agent.agentId, status: "active", claimedAt: now, clockStartedAt: now },
          });
      if (isWaitingForWork(bug.substatus)) {
        await tx.bug.update({ where: { id: bug.id }, data: { ...moveTo("in_progress"), ...(bug.assigneeId ? {} : { assigneeId: user.id }) } });
        await tx.bugActivity.create({
          data: {
            bugId: bug.id,
            actorId: user.id,
            type: "status_changed",
            summary: statusChangedSummary(bug.substatus, "in_progress"),
            metadata: { field: "status", from: bug.substatus, to: "in_progress", via: "claim_ticket", claimId: claim.id },
          },
        });
      } else if (!bug.assigneeId) {
        await tx.bug.update({ where: { id: bug.id }, data: { assigneeId: user.id } });
      }
      await publish(tx, {
        organisationId: bug.organisationId,
        type: "claim.accepted",
        actorAgentId: agent.agentId,
        bugId: bug.id,
        projectId: bug.projectId,
        payload: { claimId: claim.id, issueId: bug.id, projectId: bug.projectId, beneficiaryUserId: user.id, via: "claim_ticket" },
      });
      return true;
    });
    if (!claimed) return { error: "You already have this ticket." };
  } catch (error) {
    console.error("[claim-ticket] failed", error);
    return { error: "That didn't work. Please try again." };
  }
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return { ok: true };
}
