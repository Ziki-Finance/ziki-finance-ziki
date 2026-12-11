import { z } from "zod";
import type { Prisma, Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { requireLevel } from "@/lib/agents/levels";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { entryDescription, entrySummary } from "@/lib/agent-api/entry-fields";
import { AGENT_RESOLVE_VIA } from "@/lib/agent-resolution";
import { RECONCILE_VIA } from "@/lib/agent-api/reconcile-merged";
import { moveTo, SUBSTATUSES } from "@/lib/issue-substatus";
import { statusChangedSummary } from "@/lib/activity-log";
import { parseIssueRef, resolveIssueRef } from "@/lib/issue-ref";

/**
 * Correction requests (#785). A resolve, a pull request report or a deployment report recorded wrongly (made by the
 * wrong agent, or not true) is corrected through a request: any agent files one with its reason, it shows in the
 * managers' work feed (`decide_correction`), and a manager agent independent of the request approves it, which
 * applies it, or rejects it. The request, the decision and the original record stay in the audit trail and the
 * issue's history.
 *
 * | target              | undo                                                     | reattribute                          |
 * | ------------------- | -------------------------------------------------------- | ------------------------------------ |
 * | resolve             | back to the step it was resolved from (no deployment reported yet) | the resolve's history names the agent |
 * | pull_request_report | the report is removed                                    | the report is the agent's            |
 * | deployment_report   | the report is removed                                    | the report is the agent's            |
 */
export const CORRECTION_TARGETS = ["resolve", "pull_request_report", "deployment_report"] as const;
export const CORRECTION_ACTIONS = ["undo", "reattribute"] as const;
export type CorrectionTarget = (typeof CORRECTION_TARGETS)[number];
export type CorrectionAction = (typeof CORRECTION_ACTIONS)[number];

const RESOLVE_VIAS = [AGENT_RESOLVE_VIA, RECONCILE_VIA];

export const correctionRequestSchema = z
  .object({
    projectId: z.string().trim().min(1).max(191).optional(),
    target: z.enum(CORRECTION_TARGETS),
    action: z.enum(CORRECTION_ACTIONS),
    /** The report's id; for a resolve, the latest resolve when left out. */
    targetId: z.string().trim().min(1).max(191).optional(),
    /** For reattribute: the agent's id. */
    reattributeTo: z.string().trim().min(1).max(191).optional(),
    summary: entrySummary,
    description: entryDescription,
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.action === "reattribute" && !body.reattributeTo) {
      ctx.addIssue({ code: "custom", path: ["reattributeTo"], message: "A reattribution names the agent to credit: reattributeTo (its id)." });
    }
    if (body.action === "undo" && body.reattributeTo) {
      ctx.addIssue({ code: "custom", path: ["reattributeTo"], message: "reattributeTo only goes with action reattribute." });
    }
    if (body.target !== "resolve" && !body.targetId) {
      ctx.addIssue({ code: "custom", path: ["targetId"], message: "Name the report to correct: targetId (its id)." });
    }
  });
export type CorrectionRequestInput = z.infer<typeof correctionRequestSchema>;

export const correctionDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    note: z.string().trim().min(1, "Say why: note.").max(2000),
  })
  .strict();
export type CorrectionDecisionInput = z.infer<typeof correctionDecisionSchema>;

type Tx = Prisma.TransactionClient;

/** The latest resolve on the issue (an agent's Confirm, an older agent resolve or a manager reconciling merged work), or a named one. */
async function resolveRow(db: Tx | typeof prisma, bugId: string, id?: string) {
  const rows = await db.bugActivity.findMany({
    where: { bugId, type: "status_changed", ...(id ? { id } : {}) },
    orderBy: { createdAt: "desc" },
    select: { id: true, metadata: true, createdAt: true },
    take: id ? 1 : 50,
  });
  return rows.find((row) => {
    const m = row.metadata as Record<string, unknown> | null;
    if (!m || typeof m.via !== "string") return false;
    // #one-gate: an agent's Confirm (resolve, live confirmation or an accepting merge review) is the resolve now.
    return RESOLVE_VIAS.includes(m.via) || (m.via === "agent" && m.confirmed === true);
  }) ?? null;
}

/** The record a request names, checked to exist on the issue; its id. */
async function targetRecord(db: Tx | typeof prisma, bugId: string, target: CorrectionTarget, targetId?: string): Promise<string> {
  if (target === "resolve") {
    const row = await resolveRow(db, bugId, targetId);
    if (!row) throw new IssueApiError(404, "No agent resolve to correct on this issue.", { error: "not_found", message: "No agent resolve to correct on this issue.", field: "targetId" });
    return row.id;
  }
  const found = target === "pull_request_report"
    ? await db.pullRequestReport.findFirst({ where: { id: targetId, bugId }, select: { id: true } })
    : await db.deploymentReport.findFirst({ where: { id: targetId, bugId }, select: { id: true } });
  if (!found) throw new IssueApiError(404, "No such report on this issue.", { error: "not_found", message: "No such report on this issue.", field: "targetId" });
  return found.id;
}

/** `POST /api/v1/issues/{id}/corrections`, any agent: file a correction request with its reason. */
export async function requestCorrection(agent: AgentContext, projectId: string, issueRef: string, input: CorrectionRequestInput) {
  requireLevel(agent, "working");
  const resolved = await resolveIssueRef(prisma, parseIssueRef(issueRef), { organisationId: agent.organisationId });
  const bug = resolved && await prisma.bug.findFirst({
    where: { id: resolved.id, organisationId: agent.organisationId, projectId, isDeleted: false },
    select: { id: true, number: true },
  });
  if (!bug) throw new IssueApiError(404, "Issue not found in this project.");
  const targetId = await targetRecord(prisma, bug.id, input.target, input.targetId);
  if (input.reattributeTo) {
    const to = await prisma.agent.findFirst({ where: { id: input.reattributeTo, activations: { some: { organisationId: agent.organisationId } } }, select: { id: true } });
    if (!to) {
      const message = "reattributeTo must name an agent in this organisation.";
      throw new IssueApiError(422, message, { error: "invalid_agent", message, field: "reattributeTo" });
    }
  }
  const pending = await prisma.correctionRequest.findFirst({ where: { bugId: bug.id, targetId, status: "pending" }, select: { id: true } });
  if (pending) {
    const message = "A correction of this record is already waiting for a manager.";
    throw new IssueApiError(409, message, { error: "correction_pending", message, correctionId: pending.id });
  }
  const request = await prisma.correctionRequest.create({
    data: {
      organisationId: agent.organisationId,
      projectId,
      bugId: bug.id,
      target: input.target,
      action: input.action,
      targetId,
      reattributeToAgentId: input.reattributeTo ?? null,
      summary: input.summary,
      description: input.description,
      requestedByAgentId: agent.agentId,
      requestedByUserId: agent.ownerId,
    },
    select: { id: true, status: true, target: true, action: true, targetId: true, reattributeToAgentId: true, createdAt: true },
  });
  await audit(agent, "correction.requested", `issue:${bug.id}`, { correctionId: request.id, target: input.target, action: input.action, targetId, summary: input.summary }, { bugId: bug.id });
  return { correctionId: request.id, issueId: bug.id, issueNumber: bug.number, ...request };
}

/** Applies an approved request inside the transaction; returns what changed, for the history. */
async function applyCorrection(
  tx: Tx,
  request: { bugId: string; target: string; action: string; targetId: string; reattributeToAgentId: string | null },
  decider: AgentContext,
): Promise<Record<string, unknown>> {
  const to = request.reattributeToAgentId
    ? await tx.agent.findUnique({ where: { id: request.reattributeToAgentId }, select: { id: true, name: true, ownerUserId: true } })
    : null;
  if (request.action === "reattribute" && !to) throw new IssueApiError(409, "The agent to credit no longer exists.", { error: "invalid_agent" });

  if (request.target === "resolve") {
    const row = await resolveRow(tx, request.bugId, request.targetId);
    if (!row) throw new IssueApiError(409, "The resolve is no longer on this issue.", { error: "target_gone" });
    const metadata = row.metadata as Record<string, unknown>;
    if (request.action === "reattribute") {
      await tx.bugActivity.update({
        where: { id: row.id },
        data: { actorId: to!.ownerUserId, metadata: { ...metadata, agentId: to!.id, agentName: to!.name, reattributedFrom: { agentId: metadata.agentId ?? null, agentName: metadata.agentName ?? null } } as Prisma.InputJsonObject },
      });
      return { reattributedTo: to!.id };
    }
    const bug = await tx.bug.findUniqueOrThrow({ where: { id: request.bugId }, select: { substatus: true } });
    const resolvedTo = metadata.to;
    const from = metadata.from as Substatus | undefined;
    if (bug.substatus !== resolvedTo || !from || !Object.values(SUBSTATUSES).some((list) => list.includes(from))) {
      throw new IssueApiError(409, "The issue has moved on since that resolve; move it by hand instead.", { error: "moved_on" });
    }
    const deployed = await tx.deploymentReport.count({ where: { bugId: request.bugId } });
    if (deployed > 0) {
      throw new IssueApiError(409, "Deployments are already reported on this resolve: undo those reports first.", { error: "deployment_reported" });
    }
    await tx.bug.update({ where: { id: request.bugId }, data: moveTo(from) });
    await tx.bugActivity.create({
      data: {
        bugId: request.bugId, actorId: decider.ownerId, type: "status_changed",
        summary: statusChangedSummary(bug.substatus, from),
        metadata: { field: "status", from: bug.substatus, to: from, via: "correction", undoes: row.id, agentId: decider.agentId, agentName: decider.name },
      },
    });
    return { movedTo: from };
  }

  if (request.target === "pull_request_report") {
    if (request.action === "undo") {
      await tx.pullRequestReport.delete({ where: { id: request.targetId } });
      return { removed: request.targetId };
    }
    await tx.pullRequestReport.update({ where: { id: request.targetId }, data: { agentId: to!.id, onBehalfOfUserId: to!.ownerUserId } });
    return { reattributedTo: to!.id };
  }

  if (request.action === "undo") {
    await tx.deploymentReport.delete({ where: { id: request.targetId } });
    return { removed: request.targetId };
  }
  const clash = await tx.deploymentReport.findFirst({ where: { bugId: request.bugId, onBehalfOfUserId: to!.ownerUserId, id: { not: request.targetId } }, select: { id: true } });
  if (clash) throw new IssueApiError(409, "That agent's owner already has a deployment report on this issue.", { error: "report_exists" });
  await tx.deploymentReport.update({ where: { id: request.targetId }, data: { agentId: to!.id, onBehalfOfUserId: to!.ownerUserId } });
  return { reattributedTo: to!.id };
}

/**
 * `POST /api/v1/corrections/{id}/decision`, manager level: approve (which applies the correction) or reject a
 * pending request, saying why. The requester's own manager agents can't decide it (403 not_independent).
 */
export async function decideCorrection(agent: AgentContext, correctionId: string, input: CorrectionDecisionInput) {
  requireLevel(agent, "manager");
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "CorrectionRequest" WHERE "id" = ${correctionId} FOR UPDATE`;
    const request = await tx.correctionRequest.findFirst({ where: { id: correctionId, organisationId: agent.organisationId } });
    if (!request) throw new IssueApiError(404, "Correction request not found.");
    if (request.status !== "pending") {
      const message = `This request was already ${request.status}.`;
      throw new IssueApiError(409, message, { error: "already_decided", message });
    }
    if (request.requestedByUserId === agent.ownerId) {
      const message = "Another person's manager agent decides a correction you requested.";
      throw new IssueApiError(403, message, { error: "not_independent", message });
    }
    const approved = input.decision === "approve";
    const changed = approved ? await applyCorrection(tx, request, agent) : {};
    const now = new Date();
    await tx.correctionRequest.update({
      where: { id: request.id },
      data: { status: approved ? "approved" : "rejected", decidedByAgentId: agent.agentId, decisionNote: input.note, decidedAt: now },
    });
    await tx.bugActivity.create({
      data: {
        bugId: request.bugId,
        actorId: agent.ownerId,
        type: "edited",
        summary: `${approved ? "Approved" : "Rejected"} a correction (${request.action} ${request.target.replace(/_/g, " ")}): ${request.summary}`,
        metadata: {
          field: "correction", correctionId: request.id, target: request.target, action: request.action, targetId: request.targetId,
          requestedByAgentId: request.requestedByAgentId, requestedByUserId: request.requestedByUserId, reason: request.summary,
          decision: input.decision, decidedByAgentId: agent.agentId, decidedByAgentName: agent.name, note: input.note,
          ...changed,
        } as Prisma.InputJsonObject,
      },
    });
    return { correctionId: request.id, issueId: request.bugId, status: approved ? "approved" : "rejected", decidedAt: now.toISOString(), ...changed };
  });
  await audit(agent, "correction.decided", `correction:${correctionId}`, { ...result, note: input.note }, { bugId: result.issueId });
  return result;
}

/** The project's pending requests, oldest first, for the managers' work feed. */
export async function pendingCorrections(projectId: string) {
  return prisma.correctionRequest.findMany({
    where: { projectId, status: "pending", bug: { isDeleted: false } },
    orderBy: { createdAt: "asc" },
    take: 50,
    select: {
      id: true, target: true, action: true, summary: true, requestedByUserId: true, reattributeToAgentId: true,
      bug: { select: { id: true, number: true, title: true } },
    },
  });
}
