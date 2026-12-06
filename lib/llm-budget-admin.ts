import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MAX_DAILY_ALLOWANCE_USD, parseRate, parseUsdToMicro } from "@/lib/llm-budget";

/**
 * #llm-budget: the super admin's changes to the daily allowances and to a model's stored price. Only the
 * /superadmin/llm actions call these, after `requireSuperAdmin()`; every change is kept in `LlmBudgetChange`.
 */

export type AdminResult = { ok: true } | { ok: false; error: string };

/** A model id: `claude-sonnet-5-5`, or an OpenRouter one with its provider, `typesafe/jev-1.14`. */
const MODEL_ID = /^[a-z0-9][a-z0-9.\-_/]{1,99}$/;

/** Sets the free and paid daily allowances, typed in dollars ("0.10"). */
export async function saveLlmAllowances(actorId: string, formData: FormData): Promise<AdminResult> {
  const free = parseUsdToMicro(formData.get("freeDailyUsd"), MAX_DAILY_ALLOWANCE_USD);
  const paid = parseUsdToMicro(formData.get("paidDailyUsd"), MAX_DAILY_ALLOWANCE_USD);
  if (free === null || paid === null) {
    return { ok: false, error: `Each allowance is an amount in dollars from 0 to ${MAX_DAILY_ALLOWANCE_USD}, such as 0.10.` };
  }
  await prisma.$transaction(async (tx) => {
    const before = await tx.llmBudgetSettings.findUnique({ where: { id: "default" }, select: { freeDailyMicroUsd: true, paidDailyMicroUsd: true } });
    await tx.llmBudgetSettings.upsert({
      where: { id: "default" },
      create: { id: "default", freeDailyMicroUsd: free, paidDailyMicroUsd: paid, updatedById: actorId },
      update: { freeDailyMicroUsd: free, paidDailyMicroUsd: paid, updatedById: actorId },
    });
    await tx.llmBudgetChange.create({
      data: {
        changedById: actorId,
        subject: "allowances",
        before: before ?? Prisma.JsonNull,
        after: { freeDailyMicroUsd: free, paidDailyMicroUsd: paid },
      },
    });
  });
  return { ok: true };
}

/** Sets one model's price, typed in dollars per million input and output tokens. */
export async function saveLlmRate(actorId: string, formData: FormData): Promise<AdminResult> {
  const rawModel = formData.get("model");
  const model = typeof rawModel === "string" ? rawModel.trim() : "";
  if (!MODEL_ID.test(model)) return { ok: false, error: "Give the model's id, such as claude-sonnet-5-5 or typesafe/jev-1.14." };
  const input = parseRate(formData.get("inputUsdPerMillion"));
  const output = parseRate(formData.get("outputUsdPerMillion"));
  if (!input || !output) {
    return { ok: false, error: "Each price is dollars per million tokens, from 0 to 10000 with up to four decimals, such as 3 or 15." };
  }
  await prisma.$transaction(async (tx) => {
    const before = await tx.llmModelRate.findUnique({ where: { model }, select: { inputUsdPerMillion: true, outputUsdPerMillion: true } });
    await tx.llmModelRate.upsert({
      where: { model },
      create: { model, inputUsdPerMillion: input, outputUsdPerMillion: output, updatedById: actorId },
      update: { inputUsdPerMillion: input, outputUsdPerMillion: output, updatedById: actorId },
    });
    await tx.llmBudgetChange.create({
      data: {
        changedById: actorId,
        subject: `rate:${model}`,
        before: before ? { inputUsdPerMillion: before.inputUsdPerMillion.toString(), outputUsdPerMillion: before.outputUsdPerMillion.toString() } : Prisma.JsonNull,
        after: { inputUsdPerMillion: input.toString(), outputUsdPerMillion: output.toString() },
      },
    });
  });
  return { ok: true };
}
