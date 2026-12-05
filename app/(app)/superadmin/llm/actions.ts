"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { saveLlmAllowances, saveLlmRate } from "@/lib/llm-budget-admin";

export type LlmBudgetActionResult = { error?: string; message?: string };

/** #llm-budget: the free and paid daily allowances. Super admins only. */
export async function saveLlmAllowancesAction(_prev: LlmBudgetActionResult, formData: FormData): Promise<LlmBudgetActionResult> {
  const actor = await requireSuperAdmin();
  const result = await saveLlmAllowances(actor.id, formData);
  if (!result.ok) return { error: result.error };
  revalidatePath("/superadmin/llm");
  revalidatePath("/[org]/old_settings", "layout");
  return { message: "Allowances saved." };
}

/** #llm-budget: one model's stored price. Super admins only. */
export async function saveLlmRateAction(_prev: LlmBudgetActionResult, formData: FormData): Promise<LlmBudgetActionResult> {
  const actor = await requireSuperAdmin();
  const result = await saveLlmRate(actor.id, formData);
  if (!result.ok) return { error: result.error };
  revalidatePath("/superadmin/llm");
  return { message: "Price saved." };
}
