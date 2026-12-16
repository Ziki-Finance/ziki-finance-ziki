"use server";

import { revalidatePath } from "next/cache";
import { loadOrg } from "../org-context";
import { prisma } from "@/lib/prisma";
import { layeredSection } from "@/lib/layered-notes";

export async function saveOrganisationNoteSection(formData: FormData) {
  const { user, org } = await loadOrg();
  if (!org?.admin) throw new Error("Only organisation owners and admins can edit organisation notes.");
  const section = layeredSection(String(formData.get("section") ?? ""));
  const body = String(formData.get("body") ?? "").trim();
  if (body.length > 100_000) throw new Error("A notes section must be 100,000 characters or fewer.");
  await prisma.organisationNoteSection.upsert({
    where: { organisationId_section: { organisationId: org.id, section: section.key } },
    create: { organisationId: org.id, section: section.key, name: section.name, body, editorUserId: user.id, editorName: user.name ?? "Organisation member" },
    update: { name: section.name, body, editorUserId: user.id, editorName: user.name ?? "Organisation member" },
  });
  revalidatePath(`/${org.slug}/settings/notes`);
  revalidatePath(`/${org.slug}`);
}

