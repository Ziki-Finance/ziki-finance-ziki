import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ownershipProofRequired } from "@/lib/security-checks";
import { earlierFindingsToRecheck } from "./engine";

/**
 * Scan again with agents (#security-rescan, 17 Nov): a follow-up of a finished scan. It is not a fresh job: the agents recheck every earlier finding that
 * isn't fixed (still there or fixed) and look for new problems. The earlier findings stay their own rows, so any issue
 * they were moved to carries over.
 */

/** What the confirm shows before anything starts. */
export type RescanQuote =
  | { ok: true; site: string; earlier: number }
  | { ok: false; error: string };

export type RescanOutcome =
  | { ok: true; checkId: string }
  | { ok: false; reason: "not_found" | "not_finished" | "already_rescanned"; error: string; checkId?: string };

const NOT_FOUND = "That scan isn't in your scans.";
const NOT_FINISHED = "Agents are still checking this scan. Scan it again once its report is in.";
const ALREADY = "This scan was already scanned again. Open the newest one.";

/** The scan to follow, if it's this person's, not removed, finished, and the newest of its line. */
async function rescannable(organisationId: string, userId: string, checkId: string) {
  const check = await prisma.securityCheck.findFirst({
    where: { id: checkId, organisationId, requestedById: userId, status: { not: "cancelled" } },
    select: { id: true, organisationId: true, requestedById: true, targetId: true, postedAt: true, nextCheck: { select: { id: true } }, target: { select: { value: true, verifiedAt: true } } },
  });
  if (!check) return { ok: false as const, reason: "not_found" as const, error: NOT_FOUND };
  if (check.nextCheck) return { ok: false as const, reason: "already_rescanned" as const, error: ALREADY, checkId: check.nextCheck.id };
  if (!check.postedAt) return { ok: false as const, reason: "not_finished" as const, error: NOT_FINISHED };
  return { ok: true as const, check };
}

/** The confirm's numbers: how many earlier findings are rechecked (by agents or Ziki's own checks). Starts nothing. */
export async function rescanQuote(organisationId: string, userId: string, checkId: string): Promise<RescanQuote> {
  const found = await rescannable(organisationId, userId, checkId);
  if (!found.ok) return { ok: false, error: found.error };
  const earlier = await earlierFindingsToRecheck(prisma, { organisationId, requestedById: userId, targetId: found.check.targetId }, "");
  return { ok: true, site: found.check.target.value, earlier };
}

/**
 * Starts the follow-up scan: a double click makes one rescan (a scan can be
 * followed once: `previousCheckId` is unique). The caller starts it (`kickCheck`) after answering.
 */
export async function startRescan(organisationId: string, userId: string, checkId: string): Promise<RescanOutcome> {
  const found = await rescannable(organisationId, userId, checkId);
  if (!found.ok) return found;
  const { check } = found;
  try {
    const next = await prisma.securityCheck.create({
      data: {
        organisationId: check.organisationId,
        targetId: check.targetId,
        requestedById: check.requestedById,
        previousCheckId: check.id,
        // A target proven once never asks again; no proof step while it's switched off (14 Nov plan).
        status: check.target.verifiedAt !== null || !ownershipProofRequired() ? "queued" : "awaiting_ownership",
      },
      select: { id: true },
    });
    return { ok: true, checkId: next.id };
  } catch (error) {
    // Someone (or a second click) followed this scan first.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, reason: "already_rescanned", error: ALREADY };
    throw error;
  }
}
