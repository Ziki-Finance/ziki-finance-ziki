import type { Prisma, WorkTrack } from "@prisma/client";

/** `?mywork=1` on the issue list: only the issues you are working on. */
export const MY_WORK_PARAM = "mywork";

/**
 * `?track=` on the issue list: "product" | "marketing" | "security" | "all". Defaults to "product", the app's own work:
 * security work is listed on Security (#security-track).
 */
export const TRACK_PARAM = "track";

export function parseMyWorkFilter(raw: string | string[] | null | undefined): boolean {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "1";
}

/** Parse track filter from query params. Returns "product" | "marketing" | "security" | "all". */
export function parseTrackFilter(raw: string | string[] | null | undefined): WorkTrack | "all" {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || value === "product") return "product";
  if (value === "marketing") return "marketing";
  if (value === "security") return "security";
  if (value === "all") return "all";
  return "product";
}

/** Prisma where fragment for track filter. */
export function trackWhere(track: WorkTrack | "all"): Prisma.BugWhereInput {
  if (track === "all") return {};
  return { track };
}

/**
 * Your work: issues associated with you across the full lifecycle.
 * Includes:
 * - Active claims held for you (not released)
 * - Issues directly assigned to you (assigneeId)
 * - Issues where your agent delivered work (delivery.beneficiaryUserId)
 * - Issues where your agent completed work (claim released with reason "resolved")
 * - Issues you reported (reporterId) - optional, for "Created by me" view
 * Claims and deliveries name the person they are for (`beneficiaryUserId`),
 * so your agents' work counts as yours.
 */
export function myWorkWhere(userId: string): Prisma.BugWhereInput {
  return {
    OR: [
      // Active claims for you
      { claims: { some: { beneficiaryUserId: userId, status: "active", releasedAt: null } } },
      // Directly assigned to you
      { assigneeId: userId },
      // Deliveries by your agents (agent completed work on your behalf)
      { deliveries: { some: { beneficiaryUserId: userId } } },
      // Claims released as "resolved" by your agents (work completed)
      { claims: { some: { beneficiaryUserId: userId, releaseReason: "resolved", releasedAt: { not: null } } } },
    ],
  };
}

/**
 * "Created by me" filter - issues where you are the reporter.
 * Separate from "My Work" which is about active involvement.
 */
export function createdByMeWhere(userId: string): Prisma.BugWhereInput {
  return { reporterId: userId };
}

/**
 * Project Overview's work list: issues that are yours to move, not finished
 * yet. A claim held for you (or your agents) that hasn't been released:
 * assigned work, and your delivered work on its way to live. Importance marks
 * don't count: they aren't work.
 */
export function yourWorkWhere(userId: string): Prisma.BugWhereInput {
  return {
    status: { notIn: ["resolved", "closed"] },
    claims: { some: { beneficiaryUserId: userId, status: "active", releasedAt: null } },
  };
}
