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
import { moveTo } from "@/lib/issue-substatus";
import { reviewSettingsFor } from "@/lib/ticket-review";

/**
 * Sending a ticket back to Feedback (#801, #one-ticket). A ticket verified too soon goes back for people to review,
 * as long as nothing depends on it yet: it is Open, nobody holds or held it, and it has no pull request (409
 * not_demotable otherwise, naming what blocks it). A manager agent decides. It waits at Feedback · Needs review, its
 * earlier reviews cleared, and records why on its activity.
 */
export const demoteIssueSchema = z
  .object({
    projectId: z.string().trim().min(1).max(191).optional(),
    summary: entrySummary,
    description: entryDescription,
  })
  .strict();
export type DemoteIssueInput = z.infer<typeof demoteIssueSchema>;

/** What keeps a ticket from going back to Feedback, for the 409. */
export type DemoteBlocker = "not_open" | "claim" | "pull_request";

const BLOCKER_TEXT: Record<DemoteBlocker, string> = {
  not_open: "it isn't Open",
  claim: "someone holds or held it",
  pull_request: "it has a pull request",
};

/** The blockers, given what the ticket has; empty when it can be sent back. */
export function demoteBlockers(issue: {
  substatus: string;
  claims: number;
  pullRequestUrl: string | null;
  pullRequestReports: number;
}): DemoteBlocker[] {
  const blockers: DemoteBlocker[] = [];
  if (issue.substatus !== "open") blockers.push("not_open");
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
    const [row, claims, pullRequestReports] = await Promise.all([
      tx.bug.findUniqueOrThrow({ where: { id: bug.id }, select: { pullRequestUrl: true } }),
      tx.issueClaim.count({ where: { bugId: bug.id } }),
      tx.pullRequestReport.count({ where: { bugId: bug.id } }),
    ]);
    const blockers = demoteBlockers({ substatus: fresh.substatus, claims, pullRequestUrl: row.pullRequestUrl, pullRequestReports });
    if (blockers.length) {
      const message = `This ticket can't go back to Feedback: ${blockers.map((b) => BLOCKER_TEXT[b]).join(", ")}.`;
      throw new IssueApiError(409, message, { error: "not_demotable", message, blockers });
    }
    const now = new Date();
    await tx.issueReview.deleteMany({ where: { bugId: bug.id } });
    await tx.bug.update({
      where: { id: bug.id },
      data: {
        ...moveTo("needs_review"),
        // #jev-review: it goes back to people, who review it afresh.
        reviewVerificationsNeeded: (await reviewSettingsFor(tx, agent.organisationId)).humanReview,
      },
    });
    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: agent.ownerId,
        type: "status_changed",
        summary: `Sent back to Feedback for review: ${input.summary}`,
        metadata: { via: "demoted", from: fresh.substatus, to: "needs_review", agentId: agent.agentId, agentName: agent.name, description: input.description },
      },
    });
    await publish(tx, {
      organisationId: agent.organisationId,
      type: "issue.demoted",
      actorAgentId: agent.agentId,
      bugId: bug.id,
      projectId,
      payload: { issueId: bug.id, issueNumber: bug.number, projectId, substatus: "needs_review", summary: input.summary },
    });
    return { issueId: bug.id, issueNumber: bug.number, status: "feedback" as const, substatus: "needs_review" as const, demotedAt: now.toISOString() };
  });
  await audit(agent, "issue.demoted", `issue:${bug.id}`, { summary: input.summary }, { bugId: bug.id });
  return result;
}
