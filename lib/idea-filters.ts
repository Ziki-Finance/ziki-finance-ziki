/** `?by=` on the Ideas list: who wrote the idea. */
export const IDEA_AUTHOR_PARAM = "by";

export type IdeaAuthorFilter = "people" | "agents";

export function parseIdeaAuthorFilter(raw: string | string[] | null | undefined): IdeaAuthorFilter | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "people" || value === "agents" ? value : null;
}

/** `?creator=` on the ideas and issues lists (#1613): the person who filed it (an agent's filings count as its reporter's). */
export const CREATOR_PARAM = "creator";

export function parseCreatorFilter(raw: string | string[] | null | undefined): string | null {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null;
}

/** `?favorites=1` on the issues lists (#902): only the issues the viewer starred. */
export const FAVORITES_PARAM = "favorites";
