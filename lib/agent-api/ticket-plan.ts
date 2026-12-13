import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { IssueApiError } from "@/lib/agent-api/errors";
import { issueProject } from "@/lib/agent-api/issues";
import type { AgentContext } from "@/lib/agents/require-agent";
import { parseIssueRef } from "@/lib/issue-ref";
import { hasLevel } from "@/lib/agents/levels";
import { PLAN_CONTEXT_MAX, PLAN_MAX, PLAN_SUGGESTION_MAX, PlanError, addPlanSuggestion, foldPlanSuggestion, loadPlan, proposePlan } from "@/lib/ticket-plan";

/**
 * #1713: agents and a ticket's plan. Any agent that can read the ticket reads its plan and every version; working
 * agents and above propose the plan, or its next version (with designs: their uploaded images), for their owner, and
 * suggest edits. Only people approve a plan; versions are never changed once written.
 */

export const newPlanSchema = z.object({
  projectId: z.string().optional(),
  body: z.string().trim().min(1).max(PLAN_MAX),
  /** #plan-context: what the plan is about, in simple words, for the top of its page. */
  context: z.string().trim().max(PLAN_CONTEXT_MAX).optional(),
  replaceDesigns: z.boolean().optional(),
  attachmentIds: z.array(z.string().min(1)).max(10).optional(),
}).strict();

export async function planTicket(agent: AgentContext, params: URLSearchParams, id: string, projectId?: string) {
  const scope = await issueProject(agent, params, projectId);
  const ref = parseIssueRef(id);
  const bug = await prisma.bug.findFirst({
    where: { ...scope, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
    select: { id: true },
  });
  if (!bug) throw new IssueApiError(404, "Issue not found.", { error: "not_found", message: "Issue not found." });
  return bug;
}

/** The ticket's plan (null when it has none) with every version, newest first, and absolute addresses for designs. */
export async function planJson(bugId: string, origin: string) {
  const plan = await loadPlan(bugId);
  const designs = (list: { id: string; filename: string; url: string }[]) => list.map((d) => ({ id: d.id, filename: d.filename, url: new URL(d.url, origin).toString() }));
  return {
    issueId: bugId,
    plan: plan ? {
      id: plan.id,
      version: plan.version,
      designReview: plan.designReview,
      body: plan.body,
      context: plan.context,
      designs: designs(plan.designs),
      startedBy: plan.startedBy,
      createdAt: plan.createdAt.toISOString(),
      updatedAt: plan.updatedAt.toISOString(),
      approvedBy: plan.approvals.map((a) => ({ name: a.name, at: a.at.toISOString() })),
      versions: plan.versions.map((v) => ({ version: v.number, body: v.body, by: v.agentName ?? v.authorName, for: v.agentName ? v.authorName : null, at: v.createdAt.toISOString(), designs: designs(v.designs) })),
      link: new URL(`/plan/${plan.shareToken}`, origin).toString(),
      isPublic: plan.isPublic,
      // Edit suggestions under the plan (people on the ticket, agents, guests with its public link), and whether each is folded in.
      suggestions: plan.suggestions.map((c) => ({ ...c, at: c.at.toISOString(), folded: c.folded ? { by: c.folded.by, at: c.folded.at.toISOString() } : null })),
    } : null,
  };
}

/** The ticket's plan when it has none, otherwise the plan's next version, by the agent for its owner. */
export async function agentProposePlan(agent: AgentContext, bugId: string, input: z.infer<typeof newPlanSchema>, origin: string) {
  try {
    await proposePlan({ bugId, body: input.body, context: input.context, authorId: agent.ownerId, agentId: agent.agentId, attachmentIds: input.attachmentIds, replaceDesigns: input.replaceDesigns });
  } catch (error) {
    if (error instanceof PlanError) throw new IssueApiError(409, error.message, { error: "design_review_required", message: error.message });
    throw error;
  }
  return planJson(bugId, origin);
}

export const planSuggestionSchema = z.object({ projectId: z.string().optional(), planId: z.string().optional(), body: z.string().trim().min(1).max(PLAN_SUGGESTION_MAX) }).strict();

const planError = (error: unknown) => {
  if (error instanceof PlanError) return new IssueApiError(404, error.message, { error: "not_found", message: error.message });
  return error;
};

/** An agent's edit suggestion under a plan (the current one by default), for its owner. The ticket must have a plan. */
export async function agentSuggestPlanEdit(agent: AgentContext, bugId: string, input: z.infer<typeof planSuggestionSchema>, origin: string) {
  const plan = await prisma.ticketPlan.findFirst({
    where: { bugId, discardedAt: null, ...(input.planId ? { id: input.planId } : {}) },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!plan) {
    const message = input.planId ? "Plan not found." : "This ticket has no plan to suggest edits to.";
    throw new IssueApiError(404, message, { error: "not_found", message });
  }
  try {
    await addPlanSuggestion({ planId: plan.id, body: input.body, authorId: agent.ownerId, agentId: agent.agentId });
  } catch (error) {
    throw planError(error);
  }
  return planJson(bugId, origin);
}

/** Fold an edit suggestion into its plan: the agent holding the ticket (an active claim) or a manager agent. */
export async function agentFoldPlanSuggestion(agent: AgentContext, bugId: string, suggestionId: string, origin: string) {
  const suggestion = await prisma.ticketPlanSuggestion.findFirst({ where: { id: suggestionId, plan: { bugId } }, select: { planId: true } });
  if (!suggestion) throw new IssueApiError(404, "Suggestion not found.", { error: "not_found", message: "Suggestion not found." });
  const holds = await prisma.issueClaim.findFirst({ where: { bugId, agentId: agent.agentId, status: "active", releasedAt: null }, select: { id: true } });
  if (!holds && !hasLevel(agent.level, "manager")) {
    const message = "Only the agent holding this ticket or a manager agent may fold a suggestion into the plan.";
    throw new IssueApiError(403, message, { error: "forbidden", message });
  }
  try {
    await foldPlanSuggestion(bugId, suggestion.planId, suggestionId, { userId: agent.ownerId, agentId: agent.agentId });
  } catch (error) {
    throw planError(error);
  }
  return planJson(bugId, origin);
}
