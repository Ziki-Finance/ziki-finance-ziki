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

/** Picked up or delivered within this long: the first group, leftmost in the bar (#1725). */
export const RECENT_ACTIVITY_MS = 12 * 60 * 60 * 1000;
/** The span of the second group: tickets delivered or in progress in it (#1725). */
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** What an agent did lately in an organisation (lib/agent-activity.ts reads it). */
export type AgentActivity = {
  /** When it last picked up or delivered a ticket, in ms, if within RECENT_ACTIVITY_MS; else null. */
  recentAt: number | null;
  /** Tickets it delivered in the last 7 days, each once. */
  deliveredLastWeek: number;
  /** Tickets it holds and hasn't delivered yet. */
  inProgress: number;
  /** Tickets it delivered in the last 7 days or has in progress, each once. */
  weekScore: number;
};

/** The two groups an agent is active in (#1725), or inactive when in neither. */
export type ActivityGroup = "recent" | "week" | "inactive";

/** What puts an agent in a group; missing reads as nothing done. */
type GroupSignals = { recentAt?: number | null; weekScore?: number } | null | undefined;

export function activityGroup(activity: GroupSignals): ActivityGroup {
  if (activity?.recentAt != null) return "recent";
  if ((activity?.weekScore ?? 0) > 0) return "week";
  return "inactive";
}

/** Active (#1725): in either group. An active agent looks green and glows; any other is Idle, in blue. */
export function isActive(activity: GroupSignals): boolean {
  return activityGroup(activity) !== "inactive";
}

const GROUP_ORDER: Record<ActivityGroup, number> = { recent: 0, week: 1, inactive: 2 };

/**
 * The bar's order (#1725): first whoever picked up or delivered something in the last 12 hours, the latest first;
 * then whoever delivered or has in progress the most tickets of the last 7 days; then the inactive. Each agent is in
 * one place only. Ties go to `tieBreak`, then to the order given.
 */
export function compareByActivity(
  a: GroupSignals,
  b: GroupSignals,
): number {
  const ga = activityGroup(a);
  const gb = activityGroup(b);
  if (ga !== gb) return GROUP_ORDER[ga] - GROUP_ORDER[gb];
  if (ga === "recent") return (b?.recentAt ?? 0) - (a?.recentAt ?? 0) || (b?.weekScore ?? 0) - (a?.weekScore ?? 0);
  return (b?.weekScore ?? 0) - (a?.weekScore ?? 0);
}

/** What All agents sorts an agent by. */
type InAllAgents = { id: string; name: string; status: string; activity: (NonNullable<GroupSignals> & { deliveredLastWeek?: number }) | null | undefined; deliveredInAll: number };

/**
 * All agents' order: first those at work, shown in green: not offline, and delivered something in the last 7 days or
 * have a ticket in progress; the most delivered in those 7 days first. Then everyone else by what they delivered in
 * this organisation in all. Ties go to everything delivered, then the name, then the id.
 */
export function compareInAllAgents(a: InAllAgents, b: InAllAgents): number {
  const atWork = (agent: InAllAgents) => agent.status === "working" || (agent.status !== "offline" && isActive(agent.activity));
  const aAtWork = atWork(a);
  if (aAtWork !== atWork(b)) return aAtWork ? -1 : 1;
  const lastWeek = aAtWork ? (b.activity?.deliveredLastWeek ?? 0) - (a.activity?.deliveredLastWeek ?? 0) : 0;
  return lastWeek || b.deliveredInAll - a.deliveredInAll || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * Which of other people's agents stand in the bar, in order (#dock-others, #1725): by compareByActivity, ties to
 * everything each delivered in this organisation, then the order given. At most `max` of them; when fewer are active,
 * the inactive fill the rest.
 */
export function rankOtherDockAgents<T extends { id: string }>(
  agents: T[],
  activity: Map<string, GroupSignals>,
  deliveredInAll: Map<string, number>,
  max = OTHER_DOCK_AGENTS_MAX,
): T[] {
  return agents
    .map((agent, index) => ({ agent, index }))
    .sort(
      (a, b) =>
        compareByActivity(activity.get(a.agent.id), activity.get(b.agent.id)) ||
        (deliveredInAll.get(b.agent.id) ?? 0) - (deliveredInAll.get(a.agent.id) ?? 0) ||
        a.index - b.index,
    )
    .slice(0, max)
    .map(({ agent }) => agent);
}

/**
 * Which of your own agents stand in the middle of the bar, in order (#1725): any that needs you (waiting or stuck)
 * first, then by compareByActivity. While any is active or needs you, the inactive ones are left out, so the one you
 * use isn't crowded by one you don't; with none active, they all stand there, Idle.
 */
export function ownDockAgents<T extends { status: string; recentAt?: number | null; weekScore?: number }>(agents: T[]): T[] {
  const needsYou = (agent: T) => agent.status === "waiting" || agent.status === "stuck";
  const shown = (agent: T) => needsYou(agent) || isActive(agent);
  const sorted = agents
    .map((agent, index) => ({ agent, index }))
    .sort((a, b) => Number(needsYou(b.agent)) - Number(needsYou(a.agent)) || compareByActivity(a.agent, b.agent) || a.index - b.index)
    .map(({ agent }) => agent);
  return sorted.some(shown) ? sorted.filter(shown) : sorted;
}

/**
 * What an idle agent says in the bar (#1725): an active one says what it delivered in the last 7 days ("6 delivered"),
 * or Active when it delivered nothing yet; null for an inactive one or one that isn't idle, so it says its status.
 */
export function activeIdleLabel(agent: { status: string; doneLastWeek?: number; recentAt?: number | null; weekScore?: number }): string | null {
  if (agent.status !== "idle" || !isActive(agent)) return null;
  const done = agent.doneLastWeek ?? 0;
  return done > 0 ? `${done} delivered` : "Active";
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

