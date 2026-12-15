import "server-only";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { absoluteUrl } from "@/lib/site-url";
import { getStripe } from "@/lib/stripe";
import {
  EXTRA_MEMBER_PRICE_USD,
  PAID_STATUSES,
  STARTUP_PRICE_USD,
  extraMembers,
  memberCount,
  planHref,
} from "@/lib/plans";

/**
 * Billing an organisation's plan through Stripe (#plans). One subscription per organisation:
 * - an item for Startup, $10 a month, quantity 1;
 * - from the (INCLUDED_MEMBERS + 1)th member on, an item for the extra members, $5 a month each (Business).
 * Our row (OrganisationSubscription) mirrors Stripe's subscription; the webhook keeps it in step. The extra-members
 * item follows the organisation's member count: brought in step after checkout and by the cron sweep.
 */

const STARTUP_CENTS = STARTUP_PRICE_USD * 100;
const EXTRA_MEMBER_CENTS = EXTRA_MEMBER_PRICE_USD * 100;

export class BillingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BillingError";
  }
}

/** Stripe Checkout for an organisation that has no live subscription. Returns the address to send the owner to. */
/**
 * Stripe Checkout for a new subscription. Startup is the $10 alone, whatever the member count, so a bigger organisation
 * can start on it and remove people afterwards; anyone past INCLUDED_MEMBERS still there at the next members sync
 * (syncMembers) is billed as Business. Business charges every member from the sixth from the start.
 */
export async function startCheckout(input: { organisationId: string; organisationSlug: string; organisationName: string; email: string; plan: "startup" | "business" }): Promise<string> {
  const existing = await prisma.organisationSubscription.findUnique({ where: { organisationId: input.organisationId }, select: { status: true } });
  if (existing && (PAID_STATUSES as readonly string[]).includes(existing.status)) {
    throw new BillingError("This organisation already has a plan.");
  }
  const extra = input.plan === "business" ? extraMembers(await memberCount(prisma, input.organisationId)) : 0;
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    {
      quantity: 1,
      price_data: {
        currency: "usd",
        unit_amount: STARTUP_CENTS,
        recurring: { interval: "month" },
        product_data: { name: "Ziki Startup Plan", description: `Up to 5 members in ${input.organisationName}` },
      },
    },
  ];
  if (extra > 0) {
    lineItems.push({
      quantity: extra,
      price_data: {
        currency: "usd",
        unit_amount: EXTRA_MEMBER_CENTS,
        recurring: { interval: "month" },
        product_data: { name: "Ziki Business: extra member", description: "Each member from the sixth on" },
      },
    });
  }
  const session = await getStripe().checkout.sessions.create({
    mode: "subscription",
    customer_email: input.email || undefined,
    client_reference_id: input.organisationId,
    line_items: lineItems,
    // On the subscription, so every event about it says which organisation it is for.
    subscription_data: { metadata: { organisationId: input.organisationId } },
    metadata: { organisationId: input.organisationId },
    // Stripe fills in the session, so the plan page can record it at once rather than wait for the webhook.
    success_url: `${absoluteUrl(planHref(input.organisationSlug))}&checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: absoluteUrl(planHref(input.organisationSlug)),
  });
  if (!session.url) throw new BillingError("Stripe didn't return a checkout page.");
  return session.url;
}

/** Stripe's billing page for the organisation's subscription: card, invoices, cancelling. */
export async function billingPortalUrl(organisationId: string, organisationSlug: string): Promise<string> {
  const subscription = await prisma.organisationSubscription.findUnique({ where: { organisationId }, select: { stripeCustomerId: true } });
  if (!subscription) throw new BillingError("This organisation has no plan to manage.");
  const session = await getStripe().billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: absoluteUrl(planHref(organisationSlug)),
  });
  return session.url;
}

/** The renewal date: Stripe keeps it on the subscription's items, not on the subscription. */
function periodEndOf(subscription: Stripe.Subscription): Date | null {
  const end = subscription.items.data[0]?.current_period_end;
  return end ? new Date(end * 1000) : null;
}

function customerIdOf(subscription: Stripe.Subscription): string {
  return typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
}

/** Mirrors Stripe's subscription into ours. Ignored when it isn't for an organisation we have. */
export async function applySubscription(subscription: Stripe.Subscription): Promise<"synced" | "ignored"> {
  const organisationId = subscription.metadata?.organisationId;
  if (!organisationId) return "ignored";
  if (!(await prisma.organisation.findUnique({ where: { id: organisationId }, select: { id: true } }))) return "ignored";
  const data = {
    stripeCustomerId: customerIdOf(subscription),
    stripeSubscriptionId: subscription.id,
    status: subscription.status,
    currentPeriodEnd: periodEndOf(subscription),
    cancelAtPeriodEnd: subscription.cancel_at_period_end || Boolean(subscription.cancel_at),
  };
  const current = await prisma.organisationSubscription.findUnique({ where: { organisationId }, select: { stripeSubscriptionId: true, status: true } });
  // An older, ended subscription never replaces the organisation's live one.
  if (current && current.stripeSubscriptionId !== subscription.id && (PAID_STATUSES as readonly string[]).includes(current.status) && !(PAID_STATUSES as readonly string[]).includes(subscription.status)) {
    return "ignored";
  }
  const members = await memberCount(prisma, organisationId);
  await prisma.organisationSubscription.upsert({
    where: { organisationId },
    create: { organisationId, members, ...data },
    update: data,
  });
  return "synced";
}

/** Reads the subscription from Stripe and mirrors it, so a late, old event can't undo a newer state. */
export async function syncSubscriptionById(subscriptionId: string): Promise<"synced" | "ignored"> {
  return applySubscription(await getStripe().subscriptions.retrieve(subscriptionId));
}

/** Coming back from Checkout: records the session the plan page was given, when it is this organisation's. */
export async function recordReturnFromCheckout(organisationId: string, sessionId: string): Promise<void> {
  const session = await getStripe().checkout.sessions.retrieve(sessionId);
  if (session.metadata?.organisationId !== organisationId) return;
  await recordCheckout(session);
}

/** After Checkout: the subscription it made, mirrored at once and brought in step with the members. */
export async function recordCheckout(session: Stripe.Checkout.Session): Promise<"synced" | "ignored"> {
  if (session.mode !== "subscription" || !session.subscription) return "ignored";
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
  const outcome = await syncSubscriptionById(subscriptionId);
  const organisationId = session.metadata?.organisationId;
  if (outcome === "synced" && organisationId) await syncMembers(organisationId);
  return outcome;
}

/**
 * Brings the extra-members item in step with how many members the organisation has now. Stripe prorates the
 * change. Nothing happens without a live subscription.
 */
export async function syncMembers(organisationId: string): Promise<"synced" | "unchanged" | "no_plan"> {
  const row = await prisma.organisationSubscription.findUnique({ where: { organisationId }, select: { stripeSubscriptionId: true, status: true, members: true } });
  if (!row || !(PAID_STATUSES as readonly string[]).includes(row.status)) return "no_plan";
  const members = await memberCount(prisma, organisationId);
  const extra = extraMembers(members);
  const stripe = getStripe();
  const subscription = await stripe.subscriptions.retrieve(row.stripeSubscriptionId);
  const extraItem = subscription.items.data.find((item) => item.price.unit_amount === EXTRA_MEMBER_CENTS);
  const startupItem = subscription.items.data.find((item) => item.price.unit_amount === STARTUP_CENTS);
  let changed = false;
  if (extra > 0 && extraItem && extraItem.quantity !== extra) {
    await stripe.subscriptionItems.update(extraItem.id, { quantity: extra });
    changed = true;
  } else if (extra > 0 && !extraItem && startupItem) {
    const product = typeof startupItem.price.product === "string" ? startupItem.price.product : startupItem.price.product.id;
    await stripe.subscriptionItems.create({
      subscription: subscription.id,
      quantity: extra,
      price_data: { currency: "usd", unit_amount: EXTRA_MEMBER_CENTS, recurring: { interval: "month" }, product },
    });
    changed = true;
  } else if (extra === 0 && extraItem) {
    await stripe.subscriptionItems.del(extraItem.id);
    changed = true;
  }
  if (changed || row.members !== members) {
    await prisma.organisationSubscription.update({ where: { organisationId }, data: { members } });
  }
  return changed ? "synced" : "unchanged";
}

/** The cron sweep: every live subscription whose organisation's member count changed since it was last in step. */
export async function syncAllMembers(): Promise<{ checked: number; synced: number }> {
  const rows = await prisma.organisationSubscription.findMany({
    where: { status: { in: [...PAID_STATUSES] } },
    select: { organisationId: true, members: true },
  });
  let synced = 0;
  for (const row of rows) {
    if ((await memberCount(prisma, row.organisationId)) === row.members) continue;
    if ((await syncMembers(row.organisationId)) === "synced") synced += 1;
  }
  return { checked: rows.length, synced };
}
