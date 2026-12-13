"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth-helpers";
import { BULK_REMOVAL_MAX, bulkRemoveAgents, planBulkRemoval, type BulkRemovalPlan, type BulkRemovalReport } from "@/lib/agents/bulk-removal";

const planSchema = z.object({
  organisationId: z.string().min(1),
  projectId: z.string().min(1).nullable(),
  agentIds: z.array(z.string().min(1)).min(1).max(BULK_REMOVAL_MAX),
});
const removalSchema = planSchema.extend({ includeOwners: z.boolean() });

const INVALID = `Choose between 1 and ${BULK_REMOVAL_MAX} agents, and where to remove them from.`;

/** What removing the selected agents would do (#1740), shown before anyone confirms. Changes nothing. */
export async function planBulkRemovalAction(input: z.infer<typeof planSchema>): Promise<{ ok: true; plan: BulkRemovalPlan } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  return planBulkRemoval(user, parsed.data);
}

export async function bulkRemoveAgentsAction(input: z.infer<typeof removalSchema>): Promise<{ ok: true; report: BulkRemovalReport } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = removalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: INVALID };
  const result = await bulkRemoveAgents(user, parsed.data);
  if (result.ok) {
    revalidatePath("/agents/all");
    revalidatePath("/[org]/settings", "layout");
    revalidatePath("/[org]/[project]/settings", "layout");
  }
  return result;
}
