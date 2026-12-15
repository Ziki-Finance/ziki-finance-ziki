"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { STORAGE_QUOTA_MAX_MB } from "@/lib/attachments";
import { DEFAULT_PLAN_SETTINGS, type PlanSettingsValues } from "@/lib/plans";

const FIELDS = Object.keys(DEFAULT_PLAN_SETTINGS) as (keyof PlanSettingsValues)[];

/** #plans: what each plan includes. Super admins only. */
export async function savePlanSettingsAction(formData: FormData): Promise<void> {
  const actor = await requireSuperAdmin();
  const values = {} as PlanSettingsValues;
  for (const field of FIELDS) {
    const value = Number(formData.get(field));
    if (!Number.isInteger(value) || value < 0 || value > STORAGE_QUOTA_MAX_MB) {
      redirect(`/superadmin/plans?error=${encodeURIComponent(`Give whole numbers from 0 to ${STORAGE_QUOTA_MAX_MB.toLocaleString("en-US")}.`)}`);
    }
    values[field] = value;
  }
  await prisma.planSettings.upsert({
    where: { id: "default" },
    create: { id: "default", ...values, updatedById: actor.id },
    update: { ...values, updatedById: actor.id },
  });
  revalidatePath("/superadmin/plans");
  revalidatePath("/[org]/settings", "layout");
  redirect(`/superadmin/plans?notice=${encodeURIComponent("Plans saved.")}`);
}
