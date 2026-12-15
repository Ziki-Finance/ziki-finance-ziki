import "server-only";
import Stripe from "stripe";
import { cleanEnv } from "@/lib/env-clean";

/** Thrown when Stripe isn't set up on this server: plans can't be bought, and the webhook answers 503. */
export class StripeNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StripeNotConfiguredError";
  }
}

/** The one Stripe client, made on first use so a missing key fails subscribing, not the whole app. */
let client: Stripe | null = null;

export function stripeConfigured(): boolean {
  return Boolean(cleanEnv(process.env.STRIPE_SECRET_KEY));
}

export function getStripe(): Stripe {
  const key = cleanEnv(process.env.STRIPE_SECRET_KEY);
  if (!key) throw new StripeNotConfiguredError("Payments aren't set up yet.");
  client ??= new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "Ziki" } });
  return client;
}

export function webhookSecret(): string {
  const secret = cleanEnv(process.env.STRIPE_WEBHOOK_SECRET);
  if (!secret) throw new StripeNotConfiguredError("STRIPE_WEBHOOK_SECRET is not set.");
  return secret;
}
