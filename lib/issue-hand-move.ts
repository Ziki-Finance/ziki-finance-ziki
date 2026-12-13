import { recordSendBack } from "@/lib/send-backs";
import { Substatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { moveTo, STATUS_OF } from "@/lib/issue-substatus";
import { OWNER_NOTE_MAX, ownerMove } from "@/lib/owner-moves";
import { activityCreateData, statusChangedSummary } from "@/lib/activity-log";
import { publish } from "@/lib/agent-api/events";
import { restartClaimClocks } from "@/lib/agent-api/claims";
import { issueChangePayload, publishWebEvent } from "@/lib/agent-api/web-events";
import { HAND_CLOSE_REASONS, type HandCloseReason } from "@/lib/close-reasons";
import { approveLocked, lockedTicket } from "@/lib/ticket-review";
import { IssueApiError } from "@/lib/agent-api/errors";
import { confirmableBug, confirmWork } from "@/lib/agent-api/live-confirmation";

/** The body of `POST /api/v1/issues/{id}/status` (#manager-status). */
export const handMoveBodySchema = z
  .object({
    substatus: z.enum(Substatus),
    note: z.string().max(OWNER_NOTE_MAX).optional(),
    /** Why it is closed (#close-reasons), when the move closes it; not planned when not given. */
    closeReason: z.enum(HAND_CLOSE_REASONS).optional(),
    projectId: z.string().optional(),
  })
  .strict();

/** Who moves the issue: a person (an owner or admin from the Status chip), or their manager agent. */
export type HandMover = { userId: string; name: string | null; agent: { id: string; name: string } | null };

export type HandMoveResult =
  | { ok: true; from: Substatus; to: Substatus; sendBack?: { reason: string; label: string; clears: string; detail: string | null } }
  | { ok: false; status: 404 | 409 | 400; error: string; message: string };

/**
 * Moves an issue by hand (#owner-control, #manager-status): one of the moves `OWNER_MOVES` offers for where it is now.
 * An organisation's owner or admin does it from the issue's Status chip; a manager or merger agent does it with
 * `POST /api/v1/issues/{id}/status`. Moving it out of the work (back to Open, or Closed) stops the agent holding it.
 * The history says who moved it, with their note.
 * The caller checks who may; this checks the move and makes it.
 */
export async function moveIssueByHand(
  by: HandMover,
  bugId: string,
  to: Substatus,
  note: string,
  closeReason: HandCloseReason = "not_planned",
): Promise<HandMoveResult> {
  const fail = (status: 404 | 409 | 400, error: string, message: string): HandMoveResult => ({ ok: false, status, error, message });
  const existing = await prisma.bug.findUnique({
    where: { id: bugId },
    select: { id: true, title: true, status: true, substatus: true, isDeleted: true, organisationId: true, projectId: true, reporterId: true },
  });
  if (!existing || existing.isDeleted) return fail(404, "not_found", "Issue not found");

  const move = ownerMove(existing.substatus, to, by.agent !== null);
  if (!move) return fail(409, "move_not_available", "That move isn't available from this step any more. Refresh the page to see where the issue is now.");

  const trimmed = note.trim();
  if (move.needsReason && !trimmed) return fail(400, "reason_required", "Say why you're closing it. Agents and reporters will see this.");
  if (trimmed.length > OWNER_NOTE_MAX) return fail(400, "note_too_long", `Keep the note under ${OWNER_NOTE_MAX} characters.`);

  const target = STATUS_OF[to];
  // #one-ticket: approving a Feedback ticket is the one approval path (its event).
  if (existing.status === "feedback" && target === "open") {
    try {
      await prisma.$transaction(async (tx) => {
        const scope = { organisationId: existing.organisationId, projectId: existing.projectId };
        const locked = await lockedTicket(tx, scope, bugId);
        await approveLocked(tx, scope, locked, { userId: by.userId, agentId: by.agent?.id ?? null }, by.agent ? { via: "agent_approve" } : { via: "owner" });
      });
    } catch (error) {
      if (error instanceof IssueApiError) return fail(error.status === 404 ? 404 : 409, "not_approved", error.message);
      throw error;
    }
    return { ok: true, from: existing.substatus, to };
  }
  // #one-gate: Confirm on delivered work is the one step to Live, the same as the Confirm button.
  if (move.confirmsWork) {
    const bug = await confirmableBug({ organisationId: existing.organisationId }, bugId);
    if (!bug) return fail(404, "not_found", "Issue not found");
    try {
      const result = await confirmWork(by.userId, bug, { agentId: by.agent?.id ?? null, via: by.agent ? "agent" : "person" });
      return { ok: true, from: existing.substatus, to: result.substatus as Substatus };
    } catch (error) {
      if (error instanceof IssueApiError) return fail(409, "not_delivered", error.message);
      throw error;
    }
  }
  const leavesWork = target === "open" || target === "closed";
  const data = {
    ...moveTo(to),
    ...(leavesWork ? { assigneeId: null } : {}),
    ...(target === "closed" ? { closeReason, closeEvidence: trimmed, closedAt: new Date() } : {}),
    ...(existing.status === "closed" && target !== "closed" ? { closeReason: null, closeEvidence: null, closedAt: null } : {}),
    ...(target === "closed" || target === "resolved" ? { isBoosted: false, boostedAt: null } : {}),
  };
  const releaseReason = by.agent ? "manager_agent" : "owner";
  const who = by.agent ? `by the manager agent ${by.agent.name}` : "as the owner";

  let sendBack: Awaited<ReturnType<typeof recordSendBack>> | null = null;
  const moved = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Bug" WHERE id = ${bugId} FOR UPDATE`;
    // Someone else may have moved it since the page loaded.
    const fresh = await tx.bug.findUniqueOrThrow({ where: { id: bugId }, select: { substatus: true, isDeleted: true } });
    if (fresh.isDeleted || fresh.substatus !== existing.substatus) return false;

    // #1621: delivered (or shipped) work sent back says why and what clears it, before its claims are released.
    if ((target === "in_progress" || target === "open") && ["done", "merge", "resolved"].includes(existing.status)) {
      sendBack = await recordSendBack(tx, {
        bugId,
        reason: existing.status === "resolved" ? "reopened" : "sent_back_by_owner",
        keepsClaim: target === "in_progress",
        detail: trimmed || null,
      });
    }
    await tx.bug.update({ where: { id: bugId }, data });
    // As with a manually linked PR, stop the clocks but keep holders for Confirm or send-back.
    if (to === "requires_review") {
      await tx.issueClaim.updateMany({
        where: { bugId, status: "active", releasedAt: null, deliveredAt: null },
        data: { deliveredAt: new Date() },
      });
    }
    // #claims: delivered work sent back to In progress is back with its claim, with a new 6 hours.
    if (target === "in_progress" && existing.status !== "in_progress") await restartClaimClocks(tx, bugId);

    if (leavesWork) {
      const claims = await tx.issueClaim.findMany({
        where: { bugId, releasedAt: null, status: "active" },
        select: { id: true, agentId: true, beneficiaryUserId: true },
      });
      if (claims.length > 0) {
        await tx.issueClaim.updateMany({
          where: { id: { in: claims.map((claim) => claim.id) } },
          data: { status: "released", releasedAt: new Date(), releaseReason },
        });
        for (const claim of claims) {
          await publish(tx, {
            organisationId: existing.organisationId,
            type: "claim.released",
            actorAgentId: claim.agentId,
            bugId,
            payload: { claimId: claim.id, issueId: bugId, beneficiaryUserId: claim.beneficiaryUserId, reason: releaseReason },
          });
        }
      }
    }

    await tx.bugActivity.createMany({
      data: activityCreateData([
        {
          bugId,
          actorId: by.userId,
          type: "status_changed",
          summary: `${statusChangedSummary(existing.substatus, to)} ${who}`,
          metadata: { field: "status", from: existing.substatus, to, ...(trimmed ? { note: trimmed } : {}), ...(by.agent ? { via: "manager_agent", agentId: by.agent.id } : {}) },
        },
      ]),
    });
    await publishWebEvent(tx, {
      bugId,
      type: "issue.updated",
      actorUserId: by.userId,
      payload: issueChangePayload(data as Record<string, unknown>),
    });
    return true;
  });
  if (!moved) return fail(409, "moved_meanwhile", "Someone moved this issue while you were looking. Refresh the page to see where it is now.");

  return { ok: true, from: existing.substatus, to, ...(sendBack ? { sendBack } : {}) };
}
