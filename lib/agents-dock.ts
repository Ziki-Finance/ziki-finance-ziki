import { isProjectFirstPath } from "@/lib/project-paths";
import { isReservedProjectSlug } from "@/lib/project-slug";

/** The agents strip's height (#agents-dock); the page keeps this much free at its foot. */
export const AGENTS_DOCK_HEIGHT = 76;

/** How many other people's agents stand at the right of the bar (#dock-others). */
export const OTHER_DOCK_AGENTS_MAX = 3;

/**
 * #1704: whether another person's agent stands in the bar at all. An offline agent (no work held, not seen for 24
 * hours: lib/dashboard-overview.ts `classifyAgentStatus`) has done nothing in a while and is left out.
 */
export function recentDockAgent(agent: { status: string }): boolean {
  return agent.status !== "offline";
}

/**
 * Which of other people's agents stand in the bar, in order (#dock-others, #1725): whoever delivered most first, by the
 * tickets each delivered in the last 7 days (the count the bar shows), then by everything each delivered in this
 * organisation. Ties keep the order given. At most `max` of them.
 */
export function rankOtherDockAgents<T extends { id: string }>(
  agents: T[],
  deliveredLastWeek: Map<string, number>,
  deliveredInAll: Map<string, number>,
  max = OTHER_DOCK_AGENTS_MAX,
): T[] {
  const count = (map: Map<string, number>, agent: T) => map.get(agent.id) ?? 0;
  return agents
    .map((agent, index) => ({ agent, index }))
    .sort(
      (a, b) =>
        count(deliveredLastWeek, b.agent) - count(deliveredLastWeek, a.agent) ||
        count(deliveredInAll, b.agent) - count(deliveredInAll, a.agent) ||
        a.index - b.index,
    )
    .slice(0, max)
    .map(({ agent }) => agent);
}

/**
 * What an idle agent says in the bar instead of Idle (#1725): how many tickets it delivered in the last 7 days
 * ("6 delivered"). Null when it isn't idle or delivered nothing, so it says its status (Idle for one that never
 * delivered).
 */
export function deliveredInsteadOfIdle(agent: { status: string; doneLastWeek?: number }): string | null {
  const done = agent.doneLastWeek ?? 0;
  return agent.status === "idle" && done > 0 ? `${done} delivered` : null;
}

/** How many of your own agents stand in the bar at most. */
export const OWN_DOCK_AGENTS_MAX = 2;

/**
 * Whether the agents bar is drawn on this page (#agents-dock).
 *
 * The bar is there to watch your agents work, so it is an allowlist: it shows
 * only on the pages where that happens. With no agents yet it shows too, and
 * asks you to connect one (#agents-dock-empty).
 * Everything else hides it, including pages added later until they are named
 * here. The pages, matched on whole path segments (a trailing slash is fine):
 *
 * - the organisation's `/home`, `/feed`, `/activity` and `/messages`, and `/<org>/overview`;
 * - a project's landing page `/<org>/<project>`, its `/ideas` and `/issues`
 *   pages (and below them), an issue `/<org>/<project>/<number>`,
 *   `/<org>/<project>/overview`, `/<org>/<project>/workstream`, `/<org>/<project>/agents` and `/<org>/<project>/work`;
 * - the organisation's Marketing pages, `/<org>/marketing` and below.
 *
 * An organisation's slug is any first segment that isn't a reserved top-level
 * route, so `/settings/...`, `/agents/...` and the rest never count as projects.
 * `/<org>` alone lists the organisation's projects, and an old `/<project>/...`
 * address is only passing through its redirect: neither draws the bar.
 */
export function dockVisibleOn(pathname: string | null | undefined): boolean {
  const path = pathname ?? "";
  const segments = path.split("/").filter(Boolean);
  const [first] = segments;
  if (!first) return false;
  if (first === "messages") return true;
  if (first === "finance" && segments[1] !== "admin") return true;
  if (first === "home" || first === "feed") return segments.length === 1;
  if (isReservedProjectSlug(first) || segments.length < 2 || isProjectFirstPath(path)) return false;
  // Forum pages (/<org>/forum, /<org>/<project>/forum, and threads under them) hide the dock.
  if (segments[1] === "forum" || segments[2] === "forum") return false;
  // An old /<project>/ideas, which only redirects: Ideas are at /new now.
  if (segments[1] === "ideas" && segments.length === 2) return false;
  // The organisation-wide lists (#project-filter): /<org>/overview, /<org>/issues/…, /<org>/new.
  if (segments[1] === "issues" || segments[1] === "new") return true;
  if (segments[1] === "overview") return segments.length === 2;
  // The organisation's Marketing pages (#org-marketing).
  if (segments[1] === "marketing") return true;
  // Organisation settings (#org-settings), like the person's own: no dock.
  if (segments[1] === "settings") return false;
  // A project's pages, after /<org>/<project>.
  const [page, ...below] = segments.slice(2);
  if (!page || page === "new" || page === "ideas" || page === "issues") return true;
  return below.length === 0 && (page === "overview" || page === "workstream" || page === "settings" || page === "agents" || page === "work" || /^\d+$/.test(page));
}

/**
 * Whether to show the Leaderboard link: "you can't be the only person on a
 * leaderboard", so not in an organisation of one member. When the count couldn't
 * be loaded the link stays, as it always was.
 */
export function leaderboardVisible(memberCount: number | null | undefined): boolean {
  return memberCount == null || memberCount > 1;
}

