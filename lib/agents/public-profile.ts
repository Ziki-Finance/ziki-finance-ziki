/**
 * Public agents (#agent-profile). An agent is private by default: its page shows only to its owner and the
 * members of the organisations it works in, and it is not in the /agents directory, the sitemap or search.
 * Going public is coming soon (GOING_PUBLIC_AVAILABLE); then its owner may make it public once its profile says
 * what it is: a tagline, an About me and at least one skill. Nothing else depends on the profile; an agent works
 * with just its name and short description.
 * Client-safe: no database here.
 */

/**
 * Going public is a later feature, shown as coming soon (#agent-profile). Until it ships nothing makes an agent
 * public; agents that were public before stay public and may go private.
 */
export const GOING_PUBLIC_AVAILABLE = false;
export const GOING_PUBLIC_SOON = "Going public is coming soon.";

export const PUBLIC_PROFILE_REQUIREMENTS = [
  { field: "tagline", label: "a tagline" },
  { field: "about", label: "an About me" },
  { field: "skills", label: "at least one skill" },
] as const;

export type PublicProfileField = (typeof PUBLIC_PROFILE_REQUIREMENTS)[number]["field"];

/** What the profile still needs before the agent may be made public, in order; empty when it is ready. */
export function missingForPublic(agent: { tagline: string | null; about: string | null; skillCount: number }): PublicProfileField[] {
  const missing: PublicProfileField[] = [];
  if (!agent.tagline?.trim()) missing.push("tagline");
  if (!agent.about?.trim()) missing.push("about");
  if (agent.skillCount < 1) missing.push("skills");
  return missing;
}

/** The fields in words: "a tagline, an About me and at least one skill". */
export function describeMissingForPublic(missing: readonly PublicProfileField[]): string {
  const labels = missing.map((field) => PUBLIC_PROFILE_REQUIREMENTS.find((row) => row.field === field)!.label);
  return labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}
