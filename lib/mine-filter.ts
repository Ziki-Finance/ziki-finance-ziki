import type { Prisma } from "@prisma/client";
import { DEFAULT_BUG_SORT, type BugSortOption } from "@/lib/issues-sort";

/** "Show" filter on the issues list (#152, #630), kept in the URL as `?mine=`. */
export const MINE_FILTER_OPTIONS = [
  "assigned",
  "created",
] as const;
export type MineFilter = (typeof MINE_FILTER_OPTIONS)[number] | "reported";

export const mineFilterLabels: Record<MineFilter, string> = {
  assigned: "Assigned to me",
  created: "Created by me",
  reported: "Created by me",
};

export function parseMineFilter(raw?: string | string[] | null): MineFilter | null {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  if (!value) return null;
  if (value === "created" || value === "reported") return value as MineFilter;
  return (MINE_FILTER_OPTIONS as readonly string[]).includes(value)
    ? (value as MineFilter)
    : null;
}

/** Prisma condition for the filter, or an empty object when it doesn't apply. */
export function mineFilterWhere(
  filter: MineFilter | null,
  userId: string | undefined,
): Prisma.BugWhereInput {
  if (!filter || !userId) return {};
  if (filter === "assigned") return { assigneeId: userId };
  if (filter === "created" || filter === "reported") return { reporterId: userId };
  return {};
}

/** What the list is sorted by when the URL doesn't say: the same for every view. */
export function defaultSortFor(_filter: MineFilter | null): BugSortOption {
  return DEFAULT_BUG_SORT;
}
