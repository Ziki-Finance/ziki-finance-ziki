"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { approvableTickets, APPROVE_AT_ONCE, type ApprovableTicket, type ApprovalSection } from "@/lib/approvable-tickets";
import { confirmWorkAction } from "@/app/actions/human-steps";
import { approvePlanAction } from "@/app/actions/ticket-plan";

export type SkippedTicket = { id: string; reason: string };
export type ApproveTicketsResult = { approved: string[]; skipped: SkippedTicket[] };

/**
 * Approves tickets from a Work Feed section (#1737), one by one, with the same action as approving each on its own:
 * Confirm in Delivered, the plan's thumbs up in Todo. A ticket that changed since it was listed, that you may not
 * approve or that asks something first (Confirm when GitHub doesn't agree) is skipped, with why.
 */
export async function approveTicketsAction(section: ApprovalSection, tickets: Pick<ApprovableTicket, "id" | "seen">[]): Promise<ApproveTicketsResult> {
  const user = await requireUser();
  const result: ApproveTicketsResult = { approved: [], skipped: [] };
  if ((section !== "needs" && section !== "waiting") || !Array.isArray(tickets)) return result;
  for (const { id, seen } of tickets.slice(0, APPROVE_AT_ONCE)) {
    if (typeof id !== "string") continue;
    let reason: string | null;
    try {
      reason = await approveOne(section, id, seen, user.id);
    } catch (error) {
      console.error("[approve-tickets] failed", error);
      reason = "That didn't work. Please try again.";
    }
    if (reason) result.skipped.push({ id, reason });
    else result.approved.push(id);
  }
  return result;
}

/** Approves one ticket, or says why it was left as it is. */
async function approveOne(section: ApprovalSection, id: string, seen: string, userId: string): Promise<string | null> {
  const [now] = await approvableTickets(prisma, section, { id, isDeleted: false }, userId);
  if (!now) return "It changed since you opened this list, and no longer waits for your approval here.";
  if (now.seen !== seen) return section === "needs" ? "Its delivery changed since you opened this list." : "Its plan changed since you opened this list.";
  const done = section === "needs" ? await confirmWorkAction(id) : await approvePlanAction(id, seen.split(" ")[0], true);
  if ("warning" in done) return `${done.warning} Confirm it on its own to go ahead.`;
  return "error" in done ? done.error : null;
}
