"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { ACTION_RATE_LIMITS, consumeRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";

/**
 * Star an issue for quick access (#902), or unstar it. A favourite is the viewer's own: nobody else sees it. Any
 * issue the viewer can open may be starred (a public project's, their organisation's, their project's).
 */
export async function toggleFavoriteAction(issueId: string): Promise<{ favorite?: boolean; error?: string }> {
  const user = await requireUser();
  const limit = await consumeRateLimit(`issue-favorite:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  if (typeof issueId !== "string" || !issueId) return { error: "Issue not found" };

  const issue = await prisma.bug.findFirst({
    where: {
      id: issueId,
      isDeleted: false,
      ...(user.role === "super_admin"
        ? {}
        : {
            project: {
              OR: [
                { visibility: "public" },
                { organisation: { memberships: { some: { userId: user.id } } } },
                { memberships: { some: { userId: user.id } } },
              ],
            },
          }),
    },
    select: { id: true },
  });
  if (!issue) return { error: "Issue not found" };

  const existing = await prisma.issueFavorite.findUnique({ where: { userId_bugId: { userId: user.id, bugId: issue.id } }, select: { id: true } });
  if (existing) {
    await prisma.issueFavorite.deleteMany({ where: { userId: user.id, bugId: issue.id } });
  } else {
    await prisma.issueFavorite.upsert({
      where: { userId_bugId: { userId: user.id, bugId: issue.id } },
      create: { userId: user.id, bugId: issue.id },
      update: {},
    });
  }
  revalidatePath("/[org]/[project]", "layout");
  return { favorite: !existing };
}
