import type { Prisma } from "@prisma/client";
import { PRIORITY_ASC, PRIORITY_DESC } from "@/lib/priority";

export const BUG_SORT_OPTIONS = [
  "newest",
  "recently_updated",
  "priority",
  "lowest_priority",
  "title",
  "title_desc",
  "status",
  "status_desc",
] as const;
export type BugSortOption = (typeof BUG_SORT_OPTIONS)[number];

/** #1573: the highest priority comes first. */
export const DEFAULT_BUG_SORT: BugSortOption = "priority";

export const bugSortLabels: Record<BugSortOption, string> = {
  newest: "Newest",
  recently_updated: "Recently Updated",
  priority: "Highest priority",
  lowest_priority: "Lowest priority",
  title: "Title (A–Z)",
  title_desc: "Title (Z–A)",
  status: "Status (earliest step first)",
  status_desc: "Status (latest step first)",
};

export const bugSortDescriptions: Record<BugSortOption, string> = {
  newest: "newest",
  recently_updated: "recently updated",
  priority: "highest priority",
  lowest_priority: "lowest priority",
  title: "title, A to Z",
  title_desc: "title, Z to A",
  status: "status, earliest step first",
  status_desc: "status, latest step first",
};

/** Sort key for bug lists: highest priority first (none last), then more votes, then most recently updated. */
export type BugPrioritySortKey = {
  priority: number | null;
  priorityVoteCount: number;
  updatedAt: Date | string;
};

export function isBugSortOption(value: unknown): value is BugSortOption {
  return (
    typeof value === "string" &&
    (BUG_SORT_OPTIONS as readonly string[]).includes(value)
  );
}

export function parseBugSort(
  raw?: string | string[] | null,
  /** What to use when the value is missing or unrecognised. */
  fallback: BugSortOption = DEFAULT_BUG_SORT,
): BugSortOption {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase().replace(/-/g, "_");
  if (normalized === "newest" || normalized === "new") {
    return "newest";
  }
  if (
    normalized === "recently_updated" ||
    normalized === "updated" ||
    normalized === "recent"
  ) {
    return "recently_updated";
  }
  // "importance" is what saved sorts held before priority votes (#1573).
  if (normalized === "priority" || normalized === "highest_priority" || normalized === "importance" || normalized === "most_important") {
    return "priority";
  }
  if (normalized === "lowest_priority" || normalized === "priority_asc" || normalized === "least_important") {
    return "lowest_priority";
  }
  if (normalized === "title" || normalized === "title_desc" || normalized === "status" || normalized === "status_desc") {
    return normalized;
  }
  return fallback;
}

export function getBugOrderBy(
  sort: BugSortOption,
  /** Boosted issues pin to the top. Off for a personal list (#312). */
  { boostFirst = true }: { boostFirst?: boolean } = {},
): Prisma.BugOrderByWithRelationInput[] {
  const baseOrder: Prisma.BugOrderByWithRelationInput[] = (() => {
    switch (sort) {
      case "newest":
        return [{ createdAt: "desc" }, { id: "desc" }];
      case "recently_updated":
        return [{ updatedAt: "desc" }, { id: "desc" }];
      case "priority":
        return [...PRIORITY_DESC, { updatedAt: "desc" }, { createdAt: "desc" }];
      case "lowest_priority":
        return [...PRIORITY_ASC, { updatedAt: "desc" }, { createdAt: "desc" }];
      case "title":
        return [{ title: "asc" }, { id: "asc" }];
      case "title_desc":
        return [{ title: "desc" }, { id: "desc" }];
      // The Substatus enum is declared in workflow order, so the database sorts by step.
      case "status":
        return [{ substatus: "asc" }, { updatedAt: "desc" }, { id: "desc" }];
      case "status_desc":
        return [{ substatus: "desc" }, { updatedAt: "desc" }, { id: "desc" }];
    }
  })();

  // Boosted tickets always take precedence at the top, followed by active sort
  return boostFirst
    ? [{ isBoosted: "desc" }, { boostedAt: "desc" }, ...baseOrder]
    : baseOrder;
}

export function compareBoosted<
  T extends { isBoosted?: boolean; boostedAt?: Date | string | null },
>(a: T, b: T): number {
  const aBoosted = Boolean(a.isBoosted);
  const bBoosted = Boolean(b.isBoosted);
  if (aBoosted !== bBoosted) {
    return aBoosted ? -1 : 1;
  }
  if (aBoosted && bBoosted) {
    const aTime = a.boostedAt ? new Date(a.boostedAt).getTime() : 0;
    const bTime = b.boostedAt ? new Date(b.boostedAt).getTime() : 0;
    if (bTime !== aTime) return bTime - aTime;
  }
  return 0;
}

/** Highest priority first (`direction` 1), or lowest first (-1; no priority comes first then). */
export function compareBugsByPriority(a: BugPrioritySortKey, b: BugPrioritySortKey, direction: 1 | -1 = 1): number {
  const ap = a.priority ?? 0;
  const bp = b.priority ?? 0;
  if (ap !== bp) return direction * (bp - ap);
  if (a.priorityVoteCount !== b.priorityVoteCount) return direction * (b.priorityVoteCount - a.priorityVoteCount);
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

export function compareBugsByNewest(
  a: { createdAt: Date | string; id?: string },
  b: { createdAt: Date | string; id?: string },
): number {
  const diff =
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  if (diff !== 0) return diff;
  if (a.id && b.id) return b.id.localeCompare(a.id);
  return 0;
}

export function compareBugsByRecentlyUpdated(
  a: { updatedAt?: Date | string; createdAt: Date | string; id?: string },
  b: { updatedAt?: Date | string; createdAt: Date | string; id?: string },
): number {
  const diff =
    new Date(b.updatedAt ?? b.createdAt).getTime() -
    new Date(a.updatedAt ?? a.createdAt).getTime();
  if (diff !== 0) return diff;
  if (a.id && b.id) return b.id.localeCompare(a.id);
  return 0;
}

export type BugSortableItem = {
  id?: string;
  priority: number | null;
  priorityVoteCount: number;
  isBoosted?: boolean;
  boostedAt?: Date | string | null;
  createdAt: Date | string;
  updatedAt?: Date | string;
  title?: string;
  substatus?: string;
};

/** The Substatus enum's order (prisma/schema.prisma), which is the workflow order. */
const SUBSTATUS_RANK = [
  "feedback", "needs_review", "needs_escalated_review", "open", "in_progress", "requires_review", "accepted",
  "ready_to_merge", "error", "on_dev", "on_staging", "on_prod", "published", "force_merged", "merged_broken", "closed",
];
function substatusRank(value?: string): number {
  const rank = value ? SUBSTATUS_RANK.indexOf(value) : -1;
  return rank === -1 ? SUBSTATUS_RANK.length : rank;
}

export function sortBugs<T extends BugSortableItem>(
  bugs: T[],
  sort: BugSortOption,
): T[] {
  return [...bugs].sort((a, b) => {
    const boostDiff = compareBoosted(a, b);
    if (boostDiff !== 0) return boostDiff;
    switch (sort) {
      case "newest":
        return compareBugsByNewest(a, b);
      case "recently_updated":
        return compareBugsByRecentlyUpdated(a, b);
      case "priority":
      case "lowest_priority":
        return compareBugsByPriority(
          { priority: a.priority, priorityVoteCount: a.priorityVoteCount, updatedAt: a.updatedAt ?? a.createdAt },
          { priority: b.priority, priorityVoteCount: b.priorityVoteCount, updatedAt: b.updatedAt ?? b.createdAt },
          sort === "priority" ? 1 : -1,
        );
      case "title":
      case "title_desc": {
        const diff = (a.title ?? "").localeCompare(b.title ?? "");
        return (sort === "title" ? diff : -diff) || compareBugsByNewest(a, b);
      }
      case "status":
      case "status_desc": {
        const diff = substatusRank(a.substatus) - substatusRank(b.substatus);
        return (sort === "status" ? diff : -diff) || compareBugsByRecentlyUpdated(a, b);
      }
    }
  });
}
