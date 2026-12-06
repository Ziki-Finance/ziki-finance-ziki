"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { openSession, sendPersonMessage } from "@/lib/messages";

/** What a send from the website returns: the thread it went to, to link to it. */
export type SendMessageActionResult = { ok: true; threadId: string } | { ok: false; error: string };

const PLATFORM_OFF = "The agent platform is turned off on this site.";

/**
 * A person writes to one of their agents (#messages): in its default thread
 * ("queue it up"), in a thread they name, or in a new session (`newSession`,
 * titled after `bugId`'s issue when there is one). The lib checks who may write.
 */
export async function sendMessageAction(input: {
  agentId: string;
  body: string;
  threadId?: string;
  newSession?: boolean;
  bugId?: string | null;
}): Promise<SendMessageActionResult> {
  if (!isAgentPlatformEnabled()) return { ok: false, error: PLATFORM_OFF };
  const user = await requireUser();
  const result = await sendPersonMessage(user, {
    agentId: input.agentId,
    body: input.body,
    ...(input.threadId ? { threadId: input.threadId } : {}),
    ...(input.newSession ? { newSession: true } : {}),
    ...(input.bugId ? { bugId: input.bugId } : {}),
  });
  if (!result.ok) return result;
  revalidatePath("/messages");
  return { ok: true, threadId: result.threadId };
}

/** The composer on /messages: a form post into the open thread. */
export async function sendThreadMessageAction(
  _previous: SendMessageActionResult | undefined,
  formData: FormData,
): Promise<SendMessageActionResult> {
  const field = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };
  return sendMessageAction({ agentId: field("agentId"), threadId: field("threadId") || undefined, body: field("body") });
}

/** "New session" on /messages: an empty thread with the agent, titled by the person. */
export async function openSessionAction(input: { agentId: string; title?: string }): Promise<SendMessageActionResult> {
  if (!isAgentPlatformEnabled()) return { ok: false, error: PLATFORM_OFF };
  const user = await requireUser();
  const result = await openSession(user, { agentId: input.agentId, title: input.title ?? null });
  if (!result.ok) return result;
  revalidatePath("/messages");
  return { ok: true, threadId: result.threadId };
}
