import { z } from "zod";
import { invalidInputBody } from "@/lib/agent-api/errors";
import { AGENT_EVENT_TYPES } from "@/lib/agent-api/events";
import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * Webhook subscription limits (#512).
 *
 * Each subscription can multiply outbound traffic, so an agent may keep at
 * most `MAX_SUBSCRIPTIONS_PER_AGENT` of them, the same URL only once, and may
 * narrow deliveries to some event types (`events`; empty means every event).
 */

export const MAX_SUBSCRIPTIONS_PER_AGENT = 3;

type Db = PrismaClient | Prisma.TransactionClient;

export type SubscribedWebhook = {
  id: string;
  url: string;
  enabled: boolean;
  createdAt: Date;
  events: string[];
};

export type CreateSubscriptionResult =
  | { ok: true; subscription: SubscribedWebhook }
  | { ok: false; status: 409; error: string };

/** Trim, drop blanks and duplicate event names. `[]` means "all events". */

const KNOWN_EVENT_TYPES = new Set<string>(AGENT_EVENT_TYPES);

/**
 * #500: an event type must be one the event feed publishes, so a typo is refused
 * instead of creating a subscription that never receives anything.
 */
export const createWebhookSchema = z.object({
  url: z.string().url("url must be a full https address, such as https://example.com/hook.").max(2048),
  events: z.array(
    z.string().trim().min(1).max(64).refine((type) => KNOWN_EVENT_TYPES.has(type), {
      message: "Unknown event type. Use one of validTypes.",
    }),
  ).max(50).optional(),
}).strict();

/**
 * #499: a refused body names the field that failed and why (`invalidInputBody`);
 * a bad event type also lists the valid ones.
 */
export function createWebhookError(issues: readonly z.core.$ZodIssue[]) {
  const body = invalidInputBody(issues);
  return body.field?.startsWith("events.") ? { ...body, validTypes: AGENT_EVENT_TYPES } : body;
}

export function normalizeSubscriptionEvents(events: readonly string[] | undefined): string[] {
  if (!events) return [];
  return [...new Set(events.map((event) => event.trim()).filter(Boolean))];
}

export async function createSubscriptionRecord(
  db: Db,
  params: {
    agentId: string;
    url: string;
    events: string[];
    signingSecretEncrypted: string;
  },
): Promise<CreateSubscriptionResult> {
  const executeInTransaction = async (tx: Db): Promise<CreateSubscriptionResult> => {
    // #498: lock agent row to serialize parallel subscription creations for the agent
    if ("$queryRaw" in tx && typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT "id" FROM "Agent" WHERE "id" = ${params.agentId} FOR UPDATE`;
    }

    const [existingCount, duplicate] = await Promise.all([
      tx.webhookSubscription.count({ where: { agentId: params.agentId } }),
      tx.webhookSubscription.findFirst({
        where: { agentId: params.agentId, url: params.url },
        select: { id: true },
      }),
    ]);
    if (duplicate) {
      return { ok: false, status: 409, error: "That URL is already subscribed for this agent." };
    }
    if (existingCount >= MAX_SUBSCRIPTIONS_PER_AGENT) {
      return {
        ok: false,
        status: 409,
        error: `An agent can have at most ${MAX_SUBSCRIPTIONS_PER_AGENT} webhook subscriptions. Delete one first.`,
      };
    }

    try {
      const subscription = await tx.webhookSubscription.create({
        data: {
          agentId: params.agentId,
          url: params.url,
          events: params.events,
          signingSecretEncrypted: params.signingSecretEncrypted,
        },
        select: { id: true, url: true, enabled: true, createdAt: true, events: true },
      });
      return { ok: true, subscription };
    } catch (error) {
      if (
        (error instanceof Prisma.PrismaClientKnownRequestError ||
          (typeof error === "object" && error !== null && "code" in error)) &&
        (error as { code: unknown }).code === "P2002"
      ) {
        return { ok: false, status: 409, error: "That URL is already subscribed for this agent." };
      }
      throw error;
    }
  };

  if ("$transaction" in db && typeof db.$transaction === "function") {
    return (db.$transaction as (fn: (tx: Db) => Promise<CreateSubscriptionResult>) => Promise<CreateSubscriptionResult>)(
      executeInTransaction,
    );
  }
  return executeInTransaction(db);
}
