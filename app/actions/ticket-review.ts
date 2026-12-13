"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ReviewDecision } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { ticketPath, refOf } from "@/lib/project-paths";
import { IssueApiError } from "@/lib/agent-api/errors";
import { ACTION_RATE_LIMITS, consumeRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { recordTicketReview } from "@/lib/ticket-review";

/** A Feedback ticket the person may see: in one of their organisations or projects (any, not the active one). */
async function reviewableTicket(userId: string, role: string | null | undefined, bugId: string) {
  return prisma.bug.findFirst({
    where: {
      id: bugId,
      isDeleted: false,
      ...(role === "super_admin"
        ? {}
        : { OR: [{ organisation: { memberships: { some: { userId } } } }, { project: { memberships: { some: { userId } } } }] }),
    },
    select: { id: true, number: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } },
  });
}

/**
 * #jev-review: a person approves or rejects a Feedback ticket from its page. Enough approvals open it for agents; one
 * rejection closes it. Each person counts once (lib/ticket-review.ts). Any of the person's organisations: not scoped by
 * the active-organisation cookie, as a tab may be open on another one.
 */
export async function reviewTicketAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const bugId = String(formData.get("bugId") ?? "");
  const raw = String(formData.get("decision") ?? "");
  const decision: ReviewDecision | null = raw === "approve" || raw === "reject" ? raw : null;
  const note = formData.get("note")?.toString() ?? null;
  const ticket = bugId ? await reviewableTicket(user.id, user.role, bugId) : null;
  if (!ticket || !decision) return;
  const back = ticketPath(refOf(ticket.project), ticket.number);
  const limit = await consumeRateLimit(`ticket-review:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) redirect(`${back}?error=${encodeURIComponent(RATE_LIMIT_MESSAGE)}`);
  try {
    await recordTicketReview({ user, bugId: ticket.id, decision, note });
  } catch (error) {
    if (!(error instanceof IssueApiError)) console.error("[ticket-review] failed", error);
    redirect(`${back}?error=${encodeURIComponent(error instanceof IssueApiError ? error.message : "Could not record your review. Please try again.")}`);
  }
  revalidatePath("/[org]/[project]", "layout");
  redirect(back);
}

export type QuickReviewResult = { ok?: true; error?: string; state?: string; approvals?: number; needed?: number; issueNumber?: number | null };

/**
 * #jev-review: one tap to approve (or reject) a Feedback ticket, from a list or card. The same rules as the ticket
 * page's Review panel. Answers with where the ticket is now (`state` is its substatus).
 */
export async function quickReviewTicketAction(bugId: string, decision: ReviewDecision): Promise<QuickReviewResult> {
  const user = await requireUser();
  if (typeof bugId !== "string" || !bugId || (decision !== "approve" && decision !== "reject")) return { error: "Ticket not found" };
  // One-tap Approve has no rate limit, so a person can approve a list of tickets in a row; a rejection keeps it.
  if (decision !== "approve") {
    const limit = await consumeRateLimit(`ticket-review:${user.id}`, ACTION_RATE_LIMITS.addComment);
    if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  }
  const ticket = await reviewableTicket(user.id, user.role, bugId);
  if (!ticket) return { error: "Ticket not found" };
  try {
    const result = await recordTicketReview({ user, bugId: ticket.id, decision });
    revalidatePath("/[org]/[project]", "layout");
    return { ok: true, state: result.substatus, approvals: result.approvals, needed: result.needed, issueNumber: result.approved ? ticket.number : null };
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    console.error("[ticket-review] failed", error);
    return { error: "Could not record your review. Please try again." };
  }
}

const designInput = z.object({
  bugId: z.string().min(1), versionId: z.string().min(1).nullable(),
  action: z.enum(["approve", "changes", "waive"]),
  variantChoices: z.array(z.string().min(1)).max(10).optional(),
  option: z.string().min(1).optional(), note: z.string().trim().max(2000).optional(),
  plan: z.string().trim().max(2000).optional(), warningAccepted: z.boolean().optional(),
}).strict();

/** One human decision approves the chosen version and counts towards the ticket's review threshold. */
export async function designDecisionAction(input: z.infer<typeof designInput>): Promise<{ error?: string; approved?: boolean }> {
  const user = await requireUser();
  const parsed = designInput.safeParse(input);
  if (!parsed.success) return { error: "Check your choice and try again." };
  const data = parsed.data;
  if (data.action === "waive" && !data.warningAccepted) return { error: "Confirm the warning to approve without designs." };
  const limit = await consumeRateLimit(`ticket-review:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  try {
    const result = await recordTicketReview({
      user, bugId: data.bugId, decision: data.action === "changes" ? "reject" : "approve", note: data.note,
      design: { versionId: data.versionId, variantChoices: data.variantChoices, option: data.action === "approve" ? data.option : undefined, waive: data.action === "waive", plan: data.plan },
    });
    revalidatePath("/[org]/[project]", "layout");
    return { approved: result.approved };
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    throw error;
  }
}
