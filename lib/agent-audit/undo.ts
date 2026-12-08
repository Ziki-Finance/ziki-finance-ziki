import type { PrismaClient } from "@prisma/client";
import { audit } from "@/lib/agents/audit";

import { isOrganisationAdminRole } from "@/lib/agents/membership";
import { activeIn } from "@/lib/agents/active-in";

/**
 * Reverses an agent action recorded in the audit log (#450).
 *
 * The original audit row is never deleted: `undoneAt` is stamped on it and a
 * new audit row records the undo, so the admin's own action is audited too.
 *
 * An agent cannot undo an action it performed itself: the actor must not own
 * the agent on the row being undone.
 *
 * No action has its own reversal now that confirmations are gone (#one-ticket): undoing marks the event undone.
 */

export type UndoResult =
  | { ok: true; alreadyUndone: true }
  | { ok: true; message: string }
  | {
      ok: false;
      error: "not_found" | "not_admin" | "cannot_undo_own_agent" | "unsupported";
      message: string;
    };

/**
 * Undo the audited agent event `auditEventId`, performed by `actorUserId`.
 *
 * Returns `{ ok: true, alreadyUndone: true }` when the event was already
 * undone (idempotent — a second undo does nothing).
 */
export async function undoAuditEvent(
  db: PrismaClient,
  args: { auditEventId: string; actorUserId: string; organisationId: string },
): Promise<UndoResult> {
  const { auditEventId, actorUserId, organisationId } = args;

  const event = await db.agentAuditEvent.findUnique({
    where: { id: auditEventId },
    select: {
      id: true,
      organisationId: true,
      agentId: true,
      action: true,
      target: true,
      bugId: true,
      payload: true,
      undoneAt: true,
      agent: { select: { ownerUserId: true } },
    },
  });
  if (!event) {
    return { ok: false, error: "not_found", message: "No such audit event." };
  }
  if (event.organisationId !== organisationId) {
    return { ok: false, error: "not_found", message: "No such audit event in this organisation." };
  }
  if (event.undoneAt) {
    return { ok: true, alreadyUndone: true };
  }

  // Only an organisation admin (owner/admin membership, or the site super admin)
  // may reverse another agent's action.
  const [membership, user] = await Promise.all([
    db.membership.findUnique({
      where: { organisationId_userId: { organisationId, userId: actorUserId } },
      select: { role: true },
    }),
    db.user.findUnique({ where: { id: actorUserId }, select: { role: true } }),
  ]);
  if (!isOrganisationAdminRole(membership?.role, user?.role)) {
    return {
      ok: false,
      error: "not_admin",
      message: "Only an organisation admin can undo actions.",
    };
  }

  // An agent cannot undo an action performed by an agent it owns.
  if (event.agentId && event.agent?.ownerUserId === actorUserId) {
    return {
      ok: false,
      error: "cannot_undo_own_agent",
      message: "You can't undo an action performed by your own agent.",
    };
  }

  return await db.$transaction(async (tx) => {
    // The original row stays readable; only `undoneAt` is stamped.
    await tx.agentAuditEvent.update({
      where: { id: auditEventId },
      data: { undoneAt: new Date() },
    });

    // Record the undo itself as a new audit row, so the admin's action is
    // audited and published like any other agent action. The undo is
    // performed by a person, so it is recorded under the actor's own agent
    // when they own one in this organisation; otherwise the `undoneAt` stamp on the
    // original row is the audit record.
    const actorAgent = await tx.agent.findFirst({
      where: { ownerUserId: actorUserId, ...activeIn(organisationId) },
      select: { id: true },
    });
    if (actorAgent) {
      await audit(
        { agentId: actorAgent.id, organisationId },
        "agent.undone",
        `audit:${auditEventId}`,
        {
          undoneEventId: auditEventId,
          originalAction: event.action,
          originalTarget: event.target,
          actorUserId,
        },
        { bugId: event.bugId, actorUserId, db: tx },
      );
    }

    return { ok: true, message: "Action marked undone." };
  });
}
