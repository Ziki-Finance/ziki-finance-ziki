import type { Prisma, Substatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { moveTo } from "@/lib/issue-substatus";
import { recordSendBack } from "@/lib/send-backs";
import { activityCreateData, statusChangedSummary } from "@/lib/activity-log";
import { publish } from "@/lib/agent-api/events";
import { restartClaimClocks } from "@/lib/agent-api/claims";
import { issueChangePayload, publishWebEvent } from "@/lib/agent-api/web-events";

/**
 * Reopening delivered, merged or Live work with a reason (#784). The reopen is an entry of its own (`IssueReopen`):
 * a summary of at most two sentences and a full description of why (done poorly, reverted, regressed), and whether
 * the work was reverted. It goes back to In progress for the agent still holding it, or to Open (to be claimed
 * afresh) when nobody holds it or the reopen asks for that. A Live issue reopened stops counting as deployed: it
 * leaves Live, and its "Looks fine" confirmation is cleared. The holder is told why with a send-back (#1621).
 *
 * An organisation's owner or admin reopens from the issue page; a manager or merger agent with
 * `POST /api/v1/issues/{id}/reopen-work`. The caller checks who may.
 */

export const REOPEN_SUMMARY_MAX = 400;
export const REOPEN_DESCRIPTION_MAX = 10_000;

/** At most two sentences. */
function sentences(text: string): number {
  return text.split(/(?<=[.!?])\s+(?=\S)/).filter((part) => part.trim()).length;
}

export const reopenWorkSchema = z
  .object({
    summary: z
      .string()
      .trim()
      .min(1, "Say in a sentence or two why it is reopened.")
      .max(REOPEN_SUMMARY_MAX)
      .refine((value) => sentences(value) <= 2, "Keep the summary to two sentences; put the rest in the description."),
    description: z.string().trim().min(1, "Describe why: what was wrong, what regressed, or what was reverted.").max(REOPEN_DESCRIPTION_MAX),
    /** The work was reverted (its change taken out of the code). */
    reverted: z.boolean().optional(),
    /** Put it back up for any agent to claim, even if its holder could carry on. */
    rebid: z.boolean().optional(),
    projectId: z.string().optional(),
  })
  .strict();

export type ReopenWorkInput = z.infer<typeof reopenWorkSchema>;

const REOPENABLE = ["done", "merge", "resolved"] as const;

export type ReopenView = {
  id: string;
  summary: string;
  description: string;
  reverted: boolean;
  from: Substatus;
  to: Substatus;
  byName: string | null;
  agentName: string | null;
  createdAt: string;
};

export type ReopenResult =
  | { ok: true; issueId: string; from: Substatus; to: Substatus; reopen: ReopenView; sendBack: { reason: string; label: string; clears: string; detail: string | null } }
  | { ok: false; status: 404 | 409; error: string; message: string };

export async function reopenWork(
  by: { userId: string; agent: { id: string; name: string } | null },
  bugId: string,
  input: ReopenWorkInput,
): Promise<ReopenResult> {
  const fail = (status: 404 | 409, error: string, message: string): ReopenResult => ({ ok: false, status, error, message });
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Bug" WHERE id = ${bugId} FOR UPDATE`;
    const issue = await tx.bug.findUnique({ where: { id: bugId }, select: { id: true, status: true, substatus: true, isDeleted: true, organisationId: true } });
    if (!issue || issue.isDeleted) return fail(404, "not_found", "Issue not found.");
    if (!(REOPENABLE as readonly string[]).includes(issue.status)) {
      return fail(409, "not_reopenable", "Only delivered, merged or Live work can be reopened this way. An Open or In progress issue is already being worked on; a closed one is reopened from its Status.");
    }
    const holders = await tx.issueClaim.findMany({ where: { bugId, releasedAt: null, status: "active" }, select: { id: true, agentId: true, beneficiaryUserId: true } });
    const keepsClaim = holders.length > 0 && !input.rebid;
    const to: Substatus = keepsClaim ? "in_progress" : "open";

    const sendBack = await recordSendBack(tx, { bugId, reason: "reopened", keepsClaim, detail: input.summary });
    const data: Prisma.BugUpdateInput = {
      ...moveTo(to),
      ...(to === "open" ? { assignee: { disconnect: true } } : {}),
      // A Live issue reopened stops counting as deployed.
      ...(issue.status === "resolved" ? { liveConfirmedAt: null, liveConfirmedById: null } : {}),
    };
    await tx.bug.update({ where: { id: bugId }, data });
    if (keepsClaim) {
      await restartClaimClocks(tx, bugId);
    } else if (holders.length) {
      await tx.issueClaim.updateMany({ where: { id: { in: holders.map((claim) => claim.id) } }, data: { status: "released", releasedAt: new Date(), releaseReason: "reopened" } });
      for (const claim of holders) {
        await publish(tx, {
          organisationId: issue.organisationId,
          type: "claim.released",
          actorAgentId: claim.agentId,
          bugId,
          payload: { claimId: claim.id, issueId: bugId, beneficiaryUserId: claim.beneficiaryUserId, reason: "reopened" },
        });
      }
    }
    const row = await tx.issueReopen.create({
      data: {
        bugId,
        actorUserId: by.userId,
        agentId: by.agent?.id ?? null,
        summary: input.summary,
        description: input.description,
        reverted: Boolean(input.reverted),
        fromSubstatus: issue.substatus,
        toSubstatus: to,
      },
      select: reopenSelect,
    });
    const who = by.agent ? ` by the manager agent ${by.agent.name}` : "";
    await tx.bugActivity.createMany({
      data: activityCreateData([
        {
          bugId,
          actorId: by.userId,
          type: "status_changed",
          summary: `${input.reverted ? "marked the work reverted and reopened it" : "reopened the work"}${who}: ${statusChangedSummary(issue.substatus, to)}`,
          metadata: { field: "status", from: issue.substatus, to, reopenId: row.id, reverted: Boolean(input.reverted), note: input.summary, ...(by.agent ? { via: "manager_agent", agentId: by.agent.id } : {}) },
        },
      ]),
    });
    await publish(tx, {
      organisationId: issue.organisationId,
      type: "issue.reopened",
      actorAgentId: by.agent?.id ?? null,
      bugId,
      payload: { issueId: bugId, from: issue.substatus, to, reverted: Boolean(input.reverted), summary: input.summary },
    });
    await publishWebEvent(tx, { bugId, type: "issue.updated", actorUserId: by.userId, payload: issueChangePayload(data as Record<string, unknown>) });
    return { ok: true as const, issueId: bugId, from: issue.substatus, to, reopen: reopenView(row), sendBack };
  });
}

const reopenSelect = {
  id: true,
  summary: true,
  description: true,
  reverted: true,
  fromSubstatus: true,
  toSubstatus: true,
  createdAt: true,
  actor: { select: { name: true } },
  agent: { select: { name: true } },
} satisfies Prisma.IssueReopenSelect;

function reopenView(row: Prisma.IssueReopenGetPayload<{ select: typeof reopenSelect }>): ReopenView {
  return {
    id: row.id,
    summary: row.summary,
    description: row.description,
    reverted: row.reverted,
    from: row.fromSubstatus,
    to: row.toSubstatus,
    byName: row.actor?.name ?? null,
    agentName: row.agent?.name ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** An issue's reopens, newest first, for its page and its API read. */
export async function issueReopens(db: Prisma.TransactionClient | typeof prisma, bugId: string): Promise<ReopenView[]> {
  const rows = await db.issueReopen.findMany({ where: { bugId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, select: reopenSelect });
  return rows.map(reopenView);
}
