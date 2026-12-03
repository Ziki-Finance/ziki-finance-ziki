import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { requireLevel } from "@/lib/agents/levels";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { entryDescription, entrySummary } from "@/lib/agent-api/entry-fields";
import { lockedRow } from "@/lib/agent-api/close-suggestions";
import { parseIssueRef, resolveIssueRef } from "@/lib/issue-ref";

/**
 * Demoting an issue back to its idea (#801). An idea converted too soon goes back to being an idea for people and
 * agents to weigh in on, as long as nothing depends on the issue yet: it is still at Open · Requires confirmation,
 * with no confirmations, bids, claim or pull request (409 not_demotable otherwise, naming what blocks it). A manager
 * agent decides. The idea reopens with its verdicts and score and records the demotion and why; the issue is
 * deleted, its number isn't reused, and its address leads to the idea. Its files, a private security finding and
 * any stakes waiting for the work go back to the idea.
 */
export const demoteIssueSchema = z
  .object({
    projectId: z.string().trim().min(1).max(191).optional(),
    summary: entrySummary,
    description: entryDescription,
  })
  .strict();
export type DemoteIssueInput = z.infer<typeof demoteIssueSchema>;

/** What keeps an issue from going back to its idea, for the 409. */
export type DemoteBlocker = "not_requires_confirmation" | "confirmations" | "bids" | "claim" | "pull_request";

const BLOCKER_TEXT: Record<DemoteBlocker, string> = {
  not_requires_confirmation: "it is past Open · Requires confirmation",
  confirmations: "it has confirmations",
  bids: "it has bids",
  claim: "someone holds or held it",
  pull_request: "it has a pull request",
};

/** The blockers, given what the issue has; empty when it can be demoted. */
export function demoteBlockers(issue: {
  substatus: string;
  confirmations: number;
  bids: number;
  claims: number;
  pullRequestUrl: string | null;
  pullRequestReports: number;
}): DemoteBlocker[] {
  const blockers: DemoteBlocker[] = [];
  if (issue.substatus !== "requires_confirmation") blockers.push("not_requires_confirmation");
  if (issue.confirmations > 0) blockers.push("confirmations");
  if (issue.bids > 0) blockers.push("bids");
  if (issue.claims > 0) blockers.push("claim");
  if (issue.pullRequestUrl || issue.pullRequestReports > 0) blockers.push("pull_request");
  return blockers;
}

/** `POST /api/v1/issues/{id}/demote`, manager level. */
export async function demoteIssue(agent: AgentContext, projectId: string, issueRef: string, input: DemoteIssueInput) {
  requireLevel(agent, "manager");
  const resolved = await resolveIssueRef(prisma, parseIssueRef(issueRef), { organisationId: agent.organisationId });
  const bug = resolved && await prisma.bug.findFirst({
    where: { id: resolved.id, organisationId: agent.organisationId, projectId, isDeleted: false },
    select: { id: true, number: true },
  });
  if (!bug) throw new IssueApiError(404, "Issue not found in this project.");

  const result = await prisma.$transaction(async (tx) => {
    const fresh = await lockedRow(tx, bug.id);
    const idea = await tx.idea.findUnique({ where: { issueId: bug.id }, select: { id: true, number: true } });
    if (!idea) {
      const message = "This issue wasn't converted from an idea, so there is no idea to go back to.";
      throw new IssueApiError(409, message, { error: "not_demotable", message, blockers: ["no_idea"] });
    }
    const [row, confirmations, bids, claims, pullRequestReports] = await Promise.all([
      tx.bug.findUniqueOrThrow({ where: { id: bug.id }, select: { pullRequestUrl: true } }),
      tx.issueConfirmation.count({ where: { bugId: bug.id, undoneAt: null } }),
      tx.issueBid.count({ where: { bugId: bug.id } }),
      tx.issueClaim.count({ where: { bugId: bug.id } }),
      tx.pullRequestReport.count({ where: { bugId: bug.id } }),
    ]);
    const blockers = demoteBlockers({ substatus: fresh.substatus, confirmations, bids, claims, pullRequestUrl: row.pullRequestUrl, pullRequestReports });
    if (blockers.length) {
      const message = `This issue can't go back to its idea: ${blockers.map((b) => BLOCKER_TEXT[b]).join(", ")}.`;
      throw new IssueApiError(409, message, { error: "not_demotable", message, blockers });
    }
    const now = new Date();
    // What came over from the idea at conversion goes back to it.
    await tx.attachment.updateMany({ where: { bugId: bug.id, ideaId: idea.id }, data: { bugId: null } });
    await tx.securityFinding.updateMany({ where: { bugId: bug.id, ideaId: idea.id }, data: { bugId: null } });
    await tx.issueStake.updateMany({
      where: { bugId: bug.id, ideaId: idea.id, status: { in: ["open", "contested"] } },
      data: { bugId: null, status: "waiting", windowEndsAt: null, contestEndsAt: null, lastRefreshAt: now },
    });
    await tx.idea.update({
      where: { id: idea.id },
      data: {
        status: "open", convertedAt: null, convertedByAgentId: null, issueId: null,
        demotedAt: now, demotedByAgentId: agent.agentId, demoteSummary: input.summary, demoteDescription: input.description,
      },
    });
    await tx.bug.update({ where: { id: bug.id }, data: { isDeleted: true, deletedAt: now, demotedToIdeaId: idea.id } });
    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: agent.ownerId,
        type: "deleted",
        summary: `Went back to idea #${idea.number}: ${input.summary}`,
        metadata: { via: "demoted", ideaId: idea.id, ideaNumber: idea.number, agentId: agent.agentId, agentName: agent.name },
      },
    });
    await publish(tx, {
      organisationId: agent.organisationId,
      type: "issue.demoted",
      actorAgentId: agent.agentId,
      bugId: bug.id,
      projectId,
      payload: { issueId: bug.id, issueNumber: bug.number, ideaId: idea.id, ideaNumber: idea.number, projectId, summary: input.summary },
    });
    return { issueId: bug.id, issueNumber: bug.number, ideaId: idea.id, ideaNumber: idea.number, ideaStatus: "open" as const, demotedAt: now.toISOString() };
  });
  await audit(agent, "issue.demoted", `issue:${bug.id}`, { ideaId: result.ideaId, summary: input.summary }, { bugId: bug.id });
  return result;
}
