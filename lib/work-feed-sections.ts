import type { Prisma } from "@prisma/client";

/** The Work Feed's sections (#work-feed-sections): In Progress, Todo and Delivered. */
export type FeedSection = "active" | "waiting" | "needs";

/** Which issues one Work Feed section holds (#work-feed-sections), as of now. */
export function feedSectionWhere(section: FeedSection): Prisma.BugWhereInput {
  if (section === "needs") {
    // Done (#delivered-section): what waits for you: delivered work waiting for Confirm, and Live work you haven't
    // said looks fine yet. Once verified or confirmed it moves to the Live tab.
    return { OR: [
      { substatus: "requires_review" },
      { status: "resolved", substatus: { not: "merged_broken" }, liveConfirmedAt: null },
    ] };
  }
  if (section === "waiting") {
    return { substatus: "open" };
  }
  // In Progress: work under way, whether its agent is checking in or it has stalled, and force-merged work found
  // broken, waiting for a fix.
  return { substatus: { in: ["in_progress", "merged_broken"] } };
}
