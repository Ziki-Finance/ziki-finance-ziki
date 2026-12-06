import type { Prisma } from "@prisma/client";

/**
 * Sorting by the list's column headers (#column-sort). The choice is in the
 * address (`?sort=`) and remembered in a cookie per list, so the list keeps the
 * order you picked when you come back. The address wins over the cookie.
 */
export const ISSUE_SORT_COOKIE = "ziki-issue-sort";
export const IDEA_SORT_COOKIE = "ziki-idea-sort";
/** A year: the choice lasts until you pick another. */
export const SORT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Ideas take no votes (#jev-review), so they sort by when they last changed or by title. */
export const IDEA_SORT_OPTIONS = ["updated", "updated_asc", "title", "title_desc"] as const;
export type IdeaSortOption = (typeof IDEA_SORT_OPTIONS)[number];
export const DEFAULT_IDEA_SORT: IdeaSortOption = "updated";

export function parseIdeaSort(raw: string | string[] | null | undefined, fallback: IdeaSortOption = DEFAULT_IDEA_SORT): IdeaSortOption {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (IDEA_SORT_OPTIONS as readonly string[]).includes(value ?? "") ? (value as IdeaSortOption) : fallback;
}

/** The database order for an ideas sort; ties fall back to newest first. */
export function getIdeaOrderBy(sort: IdeaSortOption): Prisma.IdeaOrderByWithRelationInput[] {
  switch (sort) {
    case "title":
      return [{ title: "asc" }, { id: "asc" }];
    case "title_desc":
      return [{ title: "desc" }, { id: "desc" }];
    case "updated":
      return [{ updatedAt: "desc" }, { id: "desc" }];
    case "updated_asc":
      return [{ updatedAt: "asc" }, { id: "asc" }];
  }
}
