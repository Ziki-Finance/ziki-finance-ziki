import { cache } from "react";
import { prisma } from "@/lib/prisma";

/**
 * #1680: the organisation and project a person last worked in, kept on their account so every device returns
 * them there. Only a hint: whoever reads it checks it against the person's access, and a stale one falls back.
 */
export type LastPlace = { organisationId: string | null; projectId: string | null };

/** The person's last place, read once per request. */
export const lastPlaceFor = cache(async (userId: string): Promise<LastPlace> => {
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { lastOrganisationId: true, lastProjectId: true } });
    return { organisationId: user?.lastOrganisationId ?? null, projectId: user?.lastProjectId ?? null };
  } catch (error) {
    console.error("[last-place] read failed", error);
    return { organisationId: null, projectId: null };
  }
});

/**
 * Remember where the person is now. Only what is given changes (a `null` project forgets it), and only when it differs from what is stored, so a
 * page view in the same place writes nothing. A failure is logged and ignored: it never breaks a page.
 */
export async function rememberPlace(userId: string, place: { organisationId?: string; projectId?: string | null }): Promise<void> {
  try {
    const stored = await lastPlaceFor(userId);
    const data: { lastOrganisationId?: string; lastProjectId?: string | null } = {};
    if (place.organisationId && place.organisationId !== stored.organisationId) data.lastOrganisationId = place.organisationId;
    // `null` forgets the project: switching organisation leaves the last one's project behind.
    if (place.projectId !== undefined && place.projectId !== stored.projectId) data.lastProjectId = place.projectId;
    if (Object.keys(data).length === 0) return;
    await prisma.user.update({ where: { id: userId }, data });
  } catch (error) {
    console.error("[last-place] remember failed", error);
  }
}
