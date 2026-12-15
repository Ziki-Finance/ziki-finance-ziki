"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { isOrganisationOwner } from "@/lib/organisation-role";
import { BillingError, billingPortalUrl, startCheckout } from "@/lib/billing";
import { StripeNotConfiguredError } from "@/lib/stripe";
import { planHref } from "@/lib/plans";

/**
 * Subscribing an organisation and managing its billing (#plans). Owners only: the organisation comes from the form,
 * and the signed-in person must own it.
 */
async function ownedOrganisation(formData: FormData) {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  const organisation = await prisma.organisation.findUnique({
    where: { id: organisationId },
    select: { id: true, slug: true, name: true, memberships: { where: { userId: user.id }, select: { role: true } } },
  });
  if (!organisation || !isOrganisationOwner(organisation.memberships[0]?.role, user.role)) redirect("/organisations");
  return { user, organisation };
}

function refused(slug: string, error: unknown): never {
  const message = error instanceof BillingError || error instanceof StripeNotConfiguredError ? error.message : "Stripe couldn't be reached. Try again.";
  if (!(error instanceof BillingError || error instanceof StripeNotConfiguredError)) console.error("[billing]", error);
  redirect(`${planHref(slug)}&error=${encodeURIComponent(message)}`);
}

/** Sends the owner to Stripe Checkout for the plan they picked: Startup or Business. */
export async function subscribeAction(formData: FormData): Promise<void> {
  const { user, organisation } = await ownedOrganisation(formData);
  const plan = formData.get("plan") === "business" ? "business" : "startup";
  let url: string;
  try {
    url = await startCheckout({ organisationId: organisation.id, organisationSlug: organisation.slug, organisationName: organisation.name, email: user.email ?? "", plan });
  } catch (error) {
    refused(organisation.slug, error);
  }
  redirect(url);
}

/** Sends the owner to Stripe's billing page: card, invoices, cancelling. */
export async function manageBillingAction(formData: FormData): Promise<void> {
  const { organisation } = await ownedOrganisation(formData);
  let url: string;
  try {
    url = await billingPortalUrl(organisation.id, organisation.slug);
  } catch (error) {
    refused(organisation.slug, error);
  }
  redirect(url);
}
