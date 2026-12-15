import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Plans (#plans). An organisation is on one of these, decided on the server from its Stripe subscription only:
 *
 * - Free: no subscription. Small limits.
 * - Startup: $10 a month for up to INCLUDED_MEMBERS members.
 * - Business: the same subscription once the organisation has more members; each member from the
 *   (INCLUDED_MEMBERS + 1)th on adds EXTRA_MEMBER_PRICE_USD a month and more of every limit.
 * - Self-hosted: $900 a month with enterprise support, arranged by talking to us (the form on /pricing). Not a
 *   subscription here.
 *
 * Security scans are part of Ziki on every plan. How much storage each plan includes is set by super admins in
 * PlanSettings; the daily AI allowance
 * is LlmBudgetSettings' free or paid one (lib/llm-budget.ts), paid on Startup and Business.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const INCLUDED_MEMBERS = 5;
export const STARTUP_PRICE_USD = 10;
export const EXTRA_MEMBER_PRICE_USD = 5;
export const SELF_HOSTED_PRICE_USD = 900;

export type PlanName = "free" | "startup" | "business";

export const PLAN_LABELS: Record<PlanName, string> = { free: "Free", startup: "Startup", business: "Business" };

/** Stripe statuses in which the organisation has its plan: paid up, or in a trial. */
export const PAID_STATUSES = ["active", "trialing"] as const;

/** Members beyond the ones Startup includes: each is billed and adds to every limit. */
export function extraMembers(members: number): number {
  return Math.max(0, members - INCLUDED_MEMBERS);
}

/** What the plan costs a month, in dollars, for this many members. */
export function monthlyPriceUsd(members: number): number {
  return STARTUP_PRICE_USD + extraMembers(members) * EXTRA_MEMBER_PRICE_USD;
}

/** The paid plan's name for this many members. */
export function paidPlanFor(members: number): Exclude<PlanName, "free"> {
  return extraMembers(members) > 0 ? "business" : "startup";
}

/** People in the organisation (agents are not members and are never counted). */
export async function memberCount(db: Db, organisationId: string): Promise<number> {
  return db.membership.count({ where: { organisationId } });
}

export type PlanSubscription = {
  status: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
};

/** Whether a subscription gives the organisation its plan right now. */
export function subscriptionIsPaid(subscription: PlanSubscription | null, now: Date = new Date()): boolean {
  if (!subscription) return false;
  if (!(PAID_STATUSES as readonly string[]).includes(subscription.status)) return false;
  return !subscription.currentPeriodEnd || subscription.currentPeriodEnd > now;
}

export type OrganisationPlan = {
  name: PlanName;
  /** True on Startup and Business. */
  paid: boolean;
  members: number;
  subscription: (PlanSubscription & { members: number }) | null;
};

/** The organisation's plan now, from server state only. */
export async function organisationPlan(db: Db, organisationId: string, now: Date = new Date()): Promise<OrganisationPlan> {
  const [members, subscription] = await Promise.all([
    memberCount(db, organisationId),
    db.organisationSubscription.findUnique({
      where: { organisationId },
      select: { status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, members: true },
    }),
  ]);
  const paid = subscriptionIsPaid(subscription, now);
  return { name: paid ? paidPlanFor(members) : "free", paid, members, subscription };
}

export type PlanSettingsValues = {
  freeStorageMb: number;
  startupStorageMb: number;
  extraMemberStorageMb: number;
};

/** What each plan includes when no row is saved yet; the same as the column defaults. */
export const DEFAULT_PLAN_SETTINGS: PlanSettingsValues = {
  freeStorageMb: 1024,
  startupStorageMb: 5120,
  extraMemberStorageMb: 2048,
};

export async function planSettings(db: Db): Promise<PlanSettingsValues> {
  const row = await db.planSettings.findUnique({ where: { id: "default" } });
  if (!row) return DEFAULT_PLAN_SETTINGS;
  const { id: _id, updatedAt: _updatedAt, updatedById: _updatedById, ...values } = row;
  return values;
}

export type PlanLimits = {
  /** Megabytes the organisation's files may take up in all. */
  storageMb: number;
};

/** What a plan includes, for an organisation with this many members. */
export function limitsFor(plan: PlanName, members: number, settings: PlanSettingsValues): PlanLimits {
  if (plan === "free") return { storageMb: settings.freeStorageMb };
  return { storageMb: settings.startupStorageMb + extraMembers(members) * settings.extraMemberStorageMb };
}

/** The organisation's plan and what it includes now. */
export async function organisationLimits(db: Db, organisationId: string, now: Date = new Date()): Promise<OrganisationPlan & { limits: PlanLimits }> {
  const [plan, settings] = await Promise.all([organisationPlan(db, organisationId, now), planSettings(db)]);
  return { ...plan, limits: limitsFor(plan.name, plan.members, settings) };
}

/** Where an organisation's plan is shown and changed: its settings, Plan section. */
export function planHref(organisationSlug: string): string {
  return `/${organisationSlug}/settings?section=plan`;
}
