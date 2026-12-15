import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { recordCheckout, syncSubscriptionById } from "@/lib/billing";
import { StripeNotConfiguredError, getStripe, webhookSecret } from "@/lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Stripe's webhook (#plans). It has no session; the signature is the authentication, checked against the raw body
 * before anything is read.
 *
 * Events it acts on (add exactly these to the endpoint in Stripe):
 * - `checkout.session.completed`: an organisation subscribed; mirror its subscription and bill its members.
 * - `customer.subscription.created`, `.updated` and `.deleted`: a plan's status or end date changed, mirror it.
 *
 * Everything it does is idempotent, so Stripe's retries and duplicate deliveries change nothing. Answering 2xx for an
 * event it doesn't handle stops Stripe retrying it; a 5xx makes Stripe retry later.
 */
export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing_signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    const body = await request.text();
    event = getStripe().webhooks.constructEvent(body, signature, webhookSecret());
  } catch (error) {
    if (error instanceof StripeNotConfiguredError) return NextResponse.json({ error: "not_configured" }, { status: 503 });
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const outcome = await recordCheckout(event.data.object);
        return NextResponse.json({ received: true, outcome });
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        // Read the subscription afresh instead of trusting the event, so a late, old event can't undo a newer one.
        const outcome = await syncSubscriptionById(event.data.object.id);
        return NextResponse.json({ received: true, outcome });
      }
      default:
        return NextResponse.json({ received: true, ignored: true });
    }
  } catch (error) {
    console.error("[stripe-webhook]", event.type, error);
    return NextResponse.json({ error: "handler_failed" }, { status: 500 });
  }
}
