import type { Prisma, ReproductionResult, TicketDomain, TicketSeverity } from "@prisma/client";

/**
 * Triage in words: what the choices are and how each reads. Client-safe; the rules are in lib/issue-triage.ts.
 * Triage is for Open tickets of the product. A ticket waits for it until its type, priority and severity are set.
 */

export const TRIAGE_PRIORITIES = ["critical", "high", "medium", "low"] as const;
export type TriagePriority = (typeof TRIAGE_PRIORITIES)[number];

/** Each triage priority as the ticket's one priority, 1 to 5 (lib/priority.ts). */
export const TRIAGE_PRIORITY_LEVEL = { critical: 5, high: 4, medium: 3, low: 2 } as const satisfies Record<TriagePriority, number>;

export const SEVERITIES = ["blocker", "major", "minor", "trivial"] as const satisfies readonly TicketSeverity[];
export const SEVERITY_LABELS: Record<TicketSeverity, string> = { blocker: "Blocker", major: "Major", minor: "Minor", trivial: "Trivial" };

export const DOMAINS = ["security", "performance", "infrastructure", "ux"] as const satisfies readonly TicketDomain[];
export const DOMAIN_LABELS: Record<TicketDomain, string> = { security: "Security", performance: "Performance", infrastructure: "Infrastructure", ux: "UX" };

/** not_relevant: there is nothing to reproduce, as in a new feature. */
export const REPRODUCTION_RESULTS = ["reproduced", "not_reproduced", "not_relevant"] as const satisfies readonly ReproductionResult[];
export const REPRODUCTION_LABELS: Record<ReproductionResult, string> = { reproduced: "Reproduced", not_reproduced: "Not reproduced", not_relevant: "Not relevant" };

/** Whether a ticket still waits for triage: Open, in the product's work, and never triaged. */
export function triagePending(ticket: { status: string; track: string; triagedAt: Date | string | null }): boolean {
  return ticket.status === "open" && ticket.track !== "marketing" && ticket.triagedAt === null;
}

/** Where an Open ticket is with triage, in order: the Todo section's filter. */
export const TRIAGE_STATUSES = ["pending", "triaged"] as const;
export type TriageStatus = (typeof TRIAGE_STATUSES)[number];
export const TRIAGE_STATUS_LABELS: Record<TriageStatus, string> = { pending: "Triage pending", triaged: "Triaged" };

/** The Open tickets of the product with this triage status: the same rule as `triagePending`. */
export function triageStatusWhere(status: TriageStatus): Prisma.BugWhereInput {
  return { status: "open", track: { not: "marketing" }, triagedAt: status === "pending" ? null : { not: null } };
}

/** The triage priority a stored level stands for. Votes can also leave a 1 (Lowest), which triage has no name for. */
export function triagePriorityOf(level: number | null): TriagePriority | null {
  return TRIAGE_PRIORITIES.find((name) => TRIAGE_PRIORITY_LEVEL[name] === level) ?? null;
}
