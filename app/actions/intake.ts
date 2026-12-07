"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { ACTION_RATE_LIMITS, consumeRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { answerIntakeQuestion, confirmIntake, IntakeError, type IntakeView } from "@/lib/intake";

/**
 * The reporter's side of the follow-up questions (#754), on the request's own page: answer a question in plain
 * words, then say whether the write-up is right. Their own agent does the same through the API.
 */
type Result = { intake?: IntakeView; error?: string };

function failed(error: unknown): Result {
  if (error instanceof IntakeError) return { error: error.message };
  throw error;
}

export async function answerIntakeAction(ideaId: string, position: number, answer: string): Promise<Result> {
  const user = await requireUser();
  const limit = await consumeRateLimit(`intake:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  if (typeof ideaId !== "string" || !Number.isInteger(position) || typeof answer !== "string") return { error: "Write an answer." };
  try {
    const intake = await prisma.$transaction((tx) => answerIntakeQuestion(tx, ideaId, { userId: user.id, agentId: null }, { position, answer }));
    revalidatePath("/[org]/[project]", "layout");
    return { intake };
  } catch (error) {
    return failed(error);
  }
}

export async function confirmIntakeAction(ideaId: string, ok: boolean, change?: string): Promise<Result> {
  const user = await requireUser();
  const limit = await consumeRateLimit(`intake:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  if (typeof ideaId !== "string") return { error: "That request doesn't exist." };
  try {
    const intake = await prisma.$transaction((tx) => confirmIntake(tx, ideaId, { userId: user.id, agentId: null }, ok ? { ok: true } : { ok: false, change: change ?? "" }));
    revalidatePath("/[org]/[project]", "layout");
    return { intake };
  } catch (error) {
    return failed(error);
  }
}
