"use server";

import { revalidatePath } from "next/cache";
import { callFileMessage, webCallFiles } from "@/lib/web-call-files";
import { prisma } from "@/lib/prisma";
import { optionalUser, requireUser } from "@/lib/auth-helpers";
import { headers } from "next/headers";
import { after } from "next/server";
import { replyToDesign } from "@/lib/design-acknowledgement";
import { designEmoji, type DesignEmoji, type DesignFeedback } from "@/lib/plan-design";
import { canContributeToProject } from "@/lib/project-permissions";
import { ACTION_RATE_LIMITS, RATE_LIMIT_MESSAGE, clientIpFrom, consumeRateLimit } from "@/lib/rate-limit";
import { addCommentAction, editBugContentAction } from "@/app/actions/issues";
import { CHAT_MESSAGE_MAX, PlanError, approvePlan, decideChatMessage, proposePlan, discardPlan, editPlan, restorePlan, setPlanPublic, addPlanSuggestion, foldPlanSuggestion, loadSharedPlan, planSharePath, withdrawPlanApproval, approveSharedPlan } from "@/lib/ticket-plan";

/**
 * #1713: the ticket page's chat and plans. Anyone who may comment on the ticket may take part. What is typed in the
 * chat goes to Ziki, which posts it as a comment or makes it the ticket's plan, or the plan's next version (with the
 * pasted images as its designs).
 */

type Result = { ok: true } | { error: string };
export type TicketChatResult =
  | { ok: true; kind: "comment" | "plan" | "edit"; reply: string; edited?: ("title" | "description")[] }
  | { error: string };

async function ticketFor(bugId: string) {
  const user = await requireUser();
  const bug = await prisma.bug.findUnique({ where: { id: bugId }, select: { id: true, isDeleted: true, projectId: true, organisationId: true } });
  if (!bug || bug.isDeleted) return { error: "Ticket not found." } as const;
  if (!(await canContributeToProject(user, bug.projectId, bug.organisationId))) return { error: "You must be a member of this project." } as const;
  return { user, bug } as const;
}

const refresh = () => revalidatePath("/[org]/[project]/[number]", "page");

export async function chatWithTicketAction(
  bugId: string,
  text: string,
  attached: File[] = [],
  history: { role: "user" | "assistant"; text: string }[] = [],
): Promise<TicketChatResult> {
  const requestedAt = new Date();
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  const body = String(text ?? "").trim().slice(0, CHAT_MESSAGE_MAX);
  if (!body) return { error: "Write a message first." };
  const limit = await consumeRateLimit(`ticket-chat:${found.user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };

  const sent = await webCallFiles(Array.isArray(attached) ? attached : [], { organisationId: found.bug.organisationId, projectId: found.bug.projectId, userId: found.user.id, source: "comment", bugId });
  if (sent.error !== undefined) return { error: sent.error };
  const decided = await decideChatMessage({
    bugId,
    organisationId: found.bug.organisationId,
    userId: found.user.id,
    text: body,
    images: sent.files.filter((file) => file.kind === "image").length,
    requestedAt,
    history: (Array.isArray(history) ? history : []).filter((t) => t && typeof t.text === "string").map((t) => ({ role: t.role === "assistant" ? "assistant" as const : "user" as const, content: t.text.slice(0, CHAT_MESSAGE_MAX) })),
  });

  // The ticket itself, when what was said changes it: its title, its description, or both (kept in its History).
  const edited: ("title" | "description")[] = [];
  let reply = decided.ok ? decided.decision.reply : "";
  if (decided.ok && (decided.decision.title?.trim() || decided.decision.description?.trim())) {
    const ticket = await prisma.bug.findUnique({ where: { id: bugId }, select: { title: true, description: true } });
    const title = decided.decision.title?.trim() || ticket?.title || "";
    const description = decided.decision.description?.trim() || ticket?.description || "";
    const form = new FormData();
    form.set("title", title);
    form.set("description", description);
    form.set("note", `From the chat: ${body.slice(0, 400)}`);
    const result = await editBugContentAction(bugId, form);
    if (result?.error) reply = `${reply} I couldn't update the ticket itself: ${result.error}`.trim();
    else {
      if (title !== ticket?.title) edited.push("title");
      if (description !== ticket?.description) edited.push("description");
    }
  }
  if (decided.ok && decided.decision.kind === "edit") {
    if (!edited.length && !reply) return { error: "Nothing about the ticket changed." };
    refresh();
    return { ok: true, kind: "edit", reply: reply || "Updated the ticket.", edited };
  }

  if (decided.ok && decided.decision.kind === "plan") {
    try {
      const made = await proposePlan({ bugId, body: decided.decision.plan!, context: decided.decision.context, authorId: found.user.id, files: sent.files });
      refresh();
      return { ok: true, kind: "plan", reply: reply || (made.started ? "Made it the ticket's plan." : `Made it version ${made.version} of the plan.`), edited };
    } catch (error) {
      return { error: error instanceof PlanError ? error.message : callFileMessage(error) };
    }
  }

  // A comment, or Ziki couldn't decide: post it as typed, so nothing is lost.
  const form = new FormData();
  form.set("body", body);
  for (const file of attached) form.append("file", file);
  const posted = await addCommentAction(bugId, form);
  if (posted?.error) return { error: posted.error };
  refresh();
  return {
    ok: true,
    kind: "comment",
    reply: decided.ok ? reply || "Posted it as a comment." : `Posted it as a comment. ${decided.error}`,
    edited,
  };
}

/** Edit the plan: saved as a new version, with `removeDesignIds` taken off it. */
export async function editPlanAction(bugId: string, planId: string, body: string, removeDesignIds: string[] = []): Promise<Result> {
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  if (!String(body ?? "").trim()) return { error: "The plan is empty." };
  try {
    await editPlan(bugId, { body: String(body), authorId: found.user.id, planId, removeDesignIds: Array.isArray(removeDesignIds) ? removeDesignIds.map(String) : [] });
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  refresh();
  return { ok: true };
}

export async function discardPlanAction(bugId: string, planId: string): Promise<Result> {
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  try {
    await discardPlan(bugId, planId, found.user.id);
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  refresh();
  return { ok: true };
}

export async function restorePlanAction(bugId: string, planId: string): Promise<Result> {
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  try {
    await restorePlan(bugId, planId);
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  refresh();
  return { ok: true };
}

export async function approvePlanAction(bugId: string, planId: string, approve: boolean): Promise<Result> {
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  try {
    if (approve) await approvePlan(bugId, planId, found.user.id);
    else await withdrawPlanApproval(bugId, planId, found.user.id);
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  refresh();
  return { ok: true };
}

async function planOnTicket(bugId: string, planId: string) {
  return prisma.ticketPlan.findFirst({ where: { id: planId, bugId, discardedAt: null }, select: { id: true } });
}

export async function reactToDesignAction(suggestionId: string, emoji: DesignEmoji): Promise<Result> {
  if (typeof suggestionId !== "string" || !designEmoji.includes(emoji)) return { error: "Unknown reaction." };
  const note = await prisma.ticketPlanSuggestion.findUnique({
    where: { id: suggestionId },
    select: { design: { select: { version: { select: { id: true } } } },
      plan: { select: { bugId: true, discardedAt: true, versions: { orderBy: { number: "desc" }, take: 1, select: { id: true } } } } },
  });
  if (!note?.design || note.plan.discardedAt || note.design.version.id !== note.plan.versions[0]?.id)
    return { error: "This design is read-only." };
  const found = await ticketFor(note.plan.bugId);
  if ("error" in found) return { error: found.error! };
  const userId = found.user.id;
  const limit = await consumeRateLimit("design-reaction:" + userId, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  const data = { userId, suggestionId, emoji };
  const removed = await prisma.designReaction.deleteMany({ where: data });
  if (!removed.count) await prisma.designReaction.createMany({ data: [data], skipDuplicates: true });
  refresh();
  return { ok: true };
}

/** #1713: make a plan's link public (anyone with it reads and suggests edits) or private again. */
export async function setPlanPublicAction(bugId: string, planId: string, isPublic: boolean): Promise<Result> {
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  try {
    await setPlanPublic(bugId, planId, Boolean(isPublic));
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  refresh();
  return { ok: true };
}

/** #1713: an edit suggestion on a plan from someone on the ticket, as written, with a separate acknowledgement for design comments. */
export async function addPlanSuggestionAction(bugId: string, planId: string, body: string, design?: DesignFeedback): Promise<Result> {
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  if (!(await planOnTicket(bugId, planId))) return { error: "Plan not found." };
  const limit = await consumeRateLimit(`plan-suggestion:${found.user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  try {
    const id = await addPlanSuggestion({ planId, body: String(body ?? ""), authorId: found.user.id, design });
    if (design) after(() => replyToDesign(id));
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  refresh();
  return { ok: true };
}

/** #1713: fold an edit suggestion into the plan (anyone on the ticket). */
export async function foldPlanSuggestionAction(bugId: string, planId: string, suggestionId: string): Promise<Result> {
  const found = await ticketFor(bugId);
  if ("error" in found) return { error: found.error! };
  try {
    await foldPlanSuggestion(bugId, planId, suggestionId, { userId: found.user.id });
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  refresh();
  return { ok: true };
}

/**
 * #1713: an edit suggestion from the plan's own page. Someone on the ticket suggests as themself; anyone else only on a public
 * plan, with a name, limited per address.
 */
export async function sharedPlanSuggestionAction(token: string, body: string, guestName: string, design?: DesignFeedback): Promise<Result> {
  const plan = await loadSharedPlan(String(token ?? ""));
  if (!plan) return { error: "Plan not found." };
  const user = await optionalUser();
  const member = user ? await canContributeToProject(user, plan.ticket.projectId, plan.ticket.organisationId) : false;
  if (!member && !plan.isPublic) return { error: "This plan is private." };
  const who = member ? `plan-suggestion:${user!.id}` : `plan-guest:${clientIpFrom(await headers()) ?? "unknown"}`;
  const limit = await consumeRateLimit(who, member ? ACTION_RATE_LIMITS.addComment : { max: 5, windowMs: 10 * 60 * 1000 });
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  try {
    const id = await addPlanSuggestion({ planId: plan.id, body: String(body ?? ""), authorId: member ? user!.id : null, guestName: member ? null : String(guestName ?? ""), design });
    if (design && member) after(() => replyToDesign(id));
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  revalidatePath(planSharePath(token));
  refresh();
  return { ok: true };
}

/**
 * "I approve this plan, go ahead", from the plan's own page: a signed-in person approves as themself (on a public plan
 * or one of their tickets); a guest on a public plan gives their name, limited per address.
 */
export async function approveSharedPlanAction(token: string, guestName: string): Promise<Result> {
  const plan = await loadSharedPlan(String(token ?? ""));
  if (!plan) return { error: "Plan not found." };
  const user = await optionalUser();
  const member = user ? await canContributeToProject(user, plan.ticket.projectId, plan.ticket.organisationId) : false;
  if (!member && !plan.isPublic) return { error: "This plan is private." };
  const who = user ? `plan-approve:${user.id}` : `plan-guest-approve:${clientIpFrom(await headers()) ?? "unknown"}`;
  const limit = await consumeRateLimit(who, { max: 10, windowMs: 10 * 60 * 1000 });
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  try {
    await approveSharedPlan(plan.id, plan.version, user ? { userId: user.id } : { guestName: String(guestName ?? "") });
  } catch (error) {
    if (error instanceof PlanError) return { error: error.message };
    throw error;
  }
  revalidatePath(planSharePath(token));
  revalidatePath(`/plan/${token}`);
  refresh();
  return { ok: true };
}
