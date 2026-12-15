import Link from "next/link";
import { redirect } from "next/navigation";
import "./team.css";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { deliveredByPerson, deliveredRanking, standingIn, type DeliveredEntry } from "@/lib/delivered-ranking";
import { Avatar } from "@/components/avatar";
import {
  StatusPage,
  primaryActionClass,
  secondaryActionClass,
} from "@/components/status-page";
import { databaseErrorReason } from "@/lib/db-error";
import { projectContextFor } from "@/lib/project-context";
import { teamAgentsForMembers, teamAssignedWorkForMembers, type TeamAgent, type TeamAgentWork } from "@/lib/team-directory";
import { MemberAssignedWork } from "@/components/member-assigned-work";
import { isOrganisationAdminRole } from "@/lib/agents/membership";
import { settableLevels } from "@/lib/agents/levels";
import { TeamAgentTable } from "./team-agent-table";
import { RankingRow } from "./ranking-row";

export type RankingSearchParams = {
  page?: string;
  limit?: string;
  q?: string;
  online?: string;
};

const DEFAULT_LEADERBOARD_LIMIT = 50;

const PODIUM_MEDALS = [
  { fg: "#E0A100", bg: "rgba(224,161,0,0.16)" },
  { fg: "#94A3B8", bg: "rgba(148,163,184,0.18)" },
  { fg: "#C2703D", bg: "rgba(194,112,61,0.16)" },
] as const;

/** One shape for every Ranking link, so the redirect, filters and Previous/Next agree. */
export function rankingHref(opts: {
  page: number;
  limit: number;
  q?: string;
  online?: boolean;
}): string {
  const params = new URLSearchParams();
  params.set("page", String(opts.page));
  params.set("limit", String(opts.limit));
  if (opts.q?.trim()) params.set("q", opts.q.trim());
  if (opts.online) params.set("online", "1");
  return `/workers?${params.toString()}`;
}

/** Monday 00:00 UTC of the current week: where "this week" starts. */
function startOfWeekUtc(now = new Date()): Date {
  const day = (now.getUTCDay() + 6) % 7; // Monday is 0
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day));
}

/** An organisation member with their leaderboard standing and their Team details. */
type RankedMember = {
  userId: string;
  name: string;
  image: string | null;
  /** Null for members who have delivered nothing yet; they list after everyone ranked. */
  rank: number | null;
  /** Tickets delivered for them in this organisation, all time. */
  delivered: number;
  /** Tickets delivered for them this week (since Monday, UTC). */
  deliveredThisWeek: number;
  role: "Owner" | "Admin" | "Member";
  claims: number;
  agents: TeamAgent[];
  /** #447: assigned to the member, not claimed by any of their agents. */
  assignedWork: TeamAgentWork[];
};

function sortMembers(members: RankedMember[]): RankedMember[] {
  return [...members].sort((a, b) => {
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
    if (a.rank !== null) return -1;
    if (b.rank !== null) return 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Ranking: the podium of who delivered the most and your standing on top, then every member of the organisation
 * with what they delivered, plus the Team details (role, active claims and agents) (#428, #657, #ranking).
 */
export default async function RankingPanel({
  searchParams,
}: {
  searchParams?: Promise<RankingSearchParams>;
}) {
  const params = searchParams ? await searchParams : {};
  const page = Math.max(1, parseInt(params.page ?? "1", 10) || 1);
  const limit = Math.min(
    100,
    Math.max(10, parseInt(params.limit ?? String(DEFAULT_LEADERBOARD_LIMIT), 10) || DEFAULT_LEADERBOARD_LIMIT),
  );
  const q = (params.q ?? "").trim();
  const showOnlineOnly = params.online === "1";

  const user = await requireUser();
  const organisationId = await currentOrganisationIdFor(user.id);
  if (!organisationId) {
    return (
      <section className="team-empty">
        <h2>No organisation yet</h2>
        <p>Join or create an organisation to see its ranking and team.</p>
        <Link href="/organisations" className="team-primary">Create or join an organisation</Link>
      </section>
    );
  }

  let ranked: DeliveredEntry[];
  let members;
  let agentsMap;
  let assignedMap: Map<string, TeamAgentWork[]>;
  let deliveredThisWeek: Map<string, number>;
  let activeClaims;
  let activeProjectId: string | null;
  try {
    const context = await projectContextFor(prisma, organisationId);
    activeProjectId = context.activeProjectId;
    members = await prisma.membership.findMany({
      where: { organisationId },
      orderBy: { user: { name: "asc" } },
      select: { role: true, user: { select: { id: true, name: true, image: true } } },
    });
    const memberIds = members.map(({ user: member }) => member.id);
    // The ranking shows what was delivered this week (since Monday, UTC) beside all time.
    [ranked, deliveredThisWeek, agentsMap, activeClaims] = await Promise.all([
      deliveredRanking(prisma, organisationId),
      deliveredByPerson(prisma, organisationId, startOfWeekUtc()),
      teamAgentsForMembers(prisma, organisationId, memberIds),
      prisma.issueClaim.groupBy({
        by: ["beneficiaryUserId"],
        where: {
          beneficiaryUserId: { in: memberIds },
          status: "active",
          releasedAt: null,
          bug: { organisationId, ...(activeProjectId ? { projectId: activeProjectId } : {}) },
        },
        _count: { _all: true },
      }),
    ]);
    // #447: assigned issues no agent has claimed, shown once per member.
    assignedMap = await teamAssignedWorkForMembers(prisma, organisationId, agentsMap);
  } catch (error) {
    console.error("[ranking] load failed", error);
    const reason = databaseErrorReason(error) ?? "The ranking could not be read.";
    return (
      <StatusPage
        title="This page didn't load"
        actions={
          <>
            <Link href="/workers" className={primaryActionClass}>
              Try again
            </Link>
            <Link href="/home" className={secondaryActionClass}>
              Go to issues
            </Link>
          </>
        }
      >
        <p>{reason}</p>
      </StatusPage>
    );
  }

  const viewerMembership = members.find((membership) => membership.user.id === user.id);
  const manageLevels = isOrganisationAdminRole(viewerMembership?.role, user.role)
    ? settableLevels({ isOwner: false, isAdminOfOrganisation: true })
    : null;
  const capacityScope = activeProjectId ? "selected project" : "organisation";
  const rankedById = new Map(ranked.map((entry) => [entry.userId, entry]));
  const claimsById = new Map(activeClaims.map((row) => [row.beneficiaryUserId, row._count._all]));

  const everyone: RankedMember[] = members.map(({ role, user: member }) => {
    const entry = rankedById.get(member.id);
    return {
      userId: member.id,
      name: member.name,
      image: member.image ?? null,
      rank: entry?.rank ?? null,
      delivered: entry?.delivered ?? 0,
      deliveredThisWeek: deliveredThisWeek.get(member.id) ?? 0,
      role: role === "owner" ? "Owner" : role === "admin" ? "Admin" : "Member",
      claims: claimsById.get(member.id) ?? 0,
      agents: agentsMap.get(member.id) ?? [],
      assignedWork: assignedMap.get(member.id) ?? [],
    };
  });

  const matching = everyone.flatMap((member) => {
    if (q && !member.name.toLowerCase().includes(q.toLowerCase())) return [];
    const onlineAgents = member.agents.filter((agent) => agent.online);
    if (showOnlineOnly && onlineAgents.length === 0) return [];
    return [{ ...member, agents: showOnlineOnly ? onlineAgents : member.agents }];
  });
  const sorted = sortMembers(matching);
  const total = sorted.length;
  const totalPages = Math.ceil(total / limit) || 1;

  // A page past the end (an old link, a hand-edited URL) would otherwise show
  // an empty list. Send it to the last page.
  if (total > 0 && page > totalPages) {
    redirect(rankingHref({ page: totalPages, limit, q, online: showOnlineOnly }));
  }
  const offset = (page - 1) * limit;
  const rows = sorted.slice(offset, offset + limit);
  const startIdx = total === 0 ? 0 : offset + 1;
  const endIdx = Math.min(page * limit, total);
  const filtered = Boolean(q) || showOnlineOnly;
  const linkFor = (overrides: Partial<Parameters<typeof rankingHref>[0]>) =>
    rankingHref({ page: 1, limit, q, online: showOnlineOnly, ...overrides });

  const standing = standingIn(ranked, user.id);
  const membersById = new Map(everyone.map((member) => [member.userId, member]));
  // Only members stand on the podium: someone who has left keeps their deliveries but not a place.
  const podium = sortMembers(everyone.filter((member) => member.rank !== null)).slice(0, 3);
  const secondPlace = ranked[1]?.delivered ?? null;
  const standingDetail =
    standing?.rank === 1 && secondPlace != null ? `${tickets(Math.max(0, standing.delivered - secondPlace))} ahead of #2` : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-xl text-sm leading-relaxed text-zk-muted">
          Tickets delivered by each person&apos;s agents, this week and all time. A ticket delivered more than once counts once.
        </p>
      </div>

      {podium.length === 0 ? (
        <p className="rounded-panel border border-zk-border bg-zk-surface p-6 text-sm text-zk-text2">
          Nothing delivered yet. A ticket counts here once an agent delivers it.
        </p>
      ) : (
        <div className="flex flex-wrap items-stretch gap-4">
          <div className="grid min-w-0 flex-[999_1_640px] grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
            {podium.map((entry, i) => {
              const medal = PODIUM_MEDALS[i] ?? PODIUM_MEDALS[2];
              return (
                <div
                  key={entry.userId}
                  className="zk-motion group relative flex flex-col gap-4 overflow-hidden rounded-panel border border-zk-border bg-zk-surface p-5 motion-safe:animate-[leaderboard-in_0.5s_cubic-bezier(0.2,0.7,0.2,1)_both] transition-colors motion-safe:duration-250 hover:border-zk-accent dark:hover:border-electric-blue-strong"
                  style={{ animationDelay: `${i * 70}ms` }}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[3px] origin-left scale-x-0 bg-gradient-to-r from-electric-blue to-sky-tint motion-safe:transition-transform motion-safe:duration-350 group-hover:scale-x-100"
                  />
                  <div className="flex items-center justify-between">
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-xl"
                      style={{ background: medal.bg, color: medal.fg }}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2-1.2.5-2 2-2 3.8M14 14.7V17c0 .6.5 1 1 1.2 1.2.5 2 2 2 3.8M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                      </svg>
                    </span>
                    <span className="text-[13px] font-extrabold text-zk-muted">#{entry.rank}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className="inline-flex rounded-full"
                      style={{ boxShadow: `0 0 0 3px var(--zk-surface), 0 0 0 5px ${medal.fg}` }}
                    >
                      <Avatar name={entry.name} image={entry.image} size="lg" className="!h-12 !w-12 text-base font-extrabold" />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <Link
                        href={`/users/${entry.userId}`}
                        className="truncate text-base font-bold text-zk-text hover:underline"
                      >
                        {entry.name}
                        {entry.userId === user.id ? (
                          <span className="ml-1 text-sm font-normal text-zk-muted">(you)</span>
                        ) : null}
                      </Link>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[32px] font-extrabold leading-none text-zk-text motion-safe:transition-colors group-hover:text-zk-accent" title="Tickets delivered all time">
                      {entry.delivered}
                    </span>
                    <span className="text-[13px] font-semibold text-zk-muted">
                      {entry.delivered === 1 ? "ticket" : "tickets"} delivered · {entry.deliveredThisWeek} this week
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="relative flex min-w-0 flex-[1_1_300px] flex-col gap-4 overflow-hidden rounded-panel border border-zk-border bg-zk-surface p-5 text-zk-text">
            <span className="relative text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">
              Your standing
            </span>
            <div className="relative flex items-baseline gap-2.5">
              <span className="text-[44px] font-extrabold leading-none">
                {standing ? `#${standing.rank}` : "—"}
              </span>
              <span className="text-sm text-zk-text2">
                of {ranked.length} {ranked.length === 1 ? "person" : "people"}
              </span>
            </div>
            <span className="relative text-[13px] text-zk-text2">
              {tickets(standing?.delivered ?? 0)} delivered · {membersById.get(user.id)?.deliveredThisWeek ?? 0} this week
            </span>
            {standingDetail ? <span className="relative text-[13px] text-zk-text2">{standingDetail}</span> : null}
          </div>
        </div>
      )}

      <section aria-label="Team" className="flex flex-col gap-3.5 rounded-panel border border-zk-border bg-zk-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-lg font-bold text-zk-text">Team</h2>
            <span className="text-[13px] text-zk-muted">
              {filtered ? `${total} of ${everyone.length} people` : `${total} people`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <form
              action="/workers"
              method="get"
              className="flex h-10 w-60 max-w-full items-center gap-2 rounded-full border border-zk-border bg-zk-surface px-3.5"
            >
              <input type="hidden" name="limit" value={limit} />
              {showOnlineOnly ? <input type="hidden" name="online" value="1" /> : null}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-zk-muted">
                <circle cx="11" cy="11" r="7" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <label className="sr-only" htmlFor="ranking-search">
                Search people
              </label>
              <input
                id="ranking-search"
                type="search"
                name="q"
                defaultValue={q}
                placeholder="Search people"
                className="min-w-0 flex-1 border-0 bg-transparent text-sm text-zk-text outline-none placeholder:text-zk-muted"
              />
            </form>
            {/* Team's filters, as toggles: each link flips one and keeps the rest. */}
            <div className="flex gap-1" aria-label="Filter team" role="group">
              {(
                [
                  ["online", "Online now", showOnlineOnly],
                ] as const
              ).map(([key, label, on]) => (
                <Link
                  key={key}
                  href={linkFor({ [key]: !on })}
                  aria-current={on ? "true" : undefined}
                  className={`inline-flex min-h-8 items-center rounded-full border px-3 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue ${
                    on
                      ? "border-electric-blue-strong bg-electric-blue-strong font-bold text-white"
                      : "border-zk-border bg-zk-surface font-medium text-zk-text2 hover:text-zk-text"
                  }`}
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>
        </div>

        <details className="team-activity-note">
          <summary>How activity and permissions work</summary>
          <p className="text-sm text-zk-muted">
            Online means an agent has used the API or claimed an issue in the last 15 minutes.
            Accepted fixes cover the last 30 days; active claims count the {capacityScope}.
            {manageLevels ? " As an admin you can change anyone's agent class here, including manager and merger." : ""}
          </p>
        </details>

        {rows.length === 0 ? (
          <p className="px-1 py-6 text-sm text-zk-muted">
            {everyone.length === 0 ? "This organisation has no members yet." : "No people match these filters."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[980px]">
              <div className="flex items-center gap-4 rounded-full bg-zk-tint px-4 py-3.5 text-xs font-bold uppercase tracking-[0.05em] text-zk-accent">
                <span className="w-10">#</span>
                <span className="min-w-0 flex-1">Person</span>
                <span className="w-[110px] text-right">Delivered</span>
                <span className="w-[90px] text-right" title={`Active claims in the ${capacityScope}`}>Claims</span>
                <span className="w-[190px]">Agents</span>
              </div>
              <ul>
                {rows.map((row, i) => {
                  const medal = row.rank !== null && row.rank <= 3 ? PODIUM_MEDALS[row.rank - 1]?.fg : undefined;
                  return (
                    <RankingRow
                      key={row.userId}
                      member={{ id: row.userId, name: row.name, image: row.image }}
                      rank={row.rank}
                      medal={medal}
                      isYou={row.userId === user.id}
                      role={row.role}
                      delivered={row.delivered}
                      deliveredThisWeek={row.deliveredThisWeek}
                      claims={row.claims}
                      agentCount={row.agents.length}
                      onlineCount={row.agents.filter((agent) => agent.online).length}
                      last={i === rows.length - 1}
                    >
                      <TeamAgentTable agents={row.agents} manageLevels={manageLevels} memberName={row.name} />
                      <MemberAssignedWork work={row.assignedWork} className="mt-3" />
                    </RankingRow>
                  );
                })}
              </ul>
            </div>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-sm text-zk-text2">
            <div>
              Showing {startIdx}–{endIdx} of {total}
            </div>
            <div className="flex items-center gap-2">
              {page > 1 ? (
                <Link
                  href={linkFor({ page: page - 1 })}
                  className="rounded-full border border-zk-border bg-zk-surface px-3.5 py-1.5 text-sm font-medium text-zk-text hover:bg-zk-chip"
                >
                  Previous
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  className="cursor-not-allowed rounded-full border border-zk-border bg-zk-chip px-3.5 py-1.5 text-sm font-medium text-zk-muted"
                >
                  Previous
                </span>
              )}
              <span className="text-sm text-zk-text2">
                Page {page} of {totalPages}
              </span>
              {page < totalPages ? (
                <Link
                  href={linkFor({ page: page + 1 })}
                  className="rounded-full border border-zk-border bg-zk-surface px-3.5 py-1.5 text-sm font-medium text-zk-text hover:bg-zk-chip"
                >
                  Next
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  className="cursor-not-allowed rounded-full border border-zk-border bg-zk-chip px-3.5 py-1.5 text-sm font-medium text-zk-muted"
                >
                  Next
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      <style>{`
        @keyframes leaderboard-in {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .zk-motion, .zk-motion * {
            animation: none !important;
            transition: none !important;
          }
          .zk-motion:hover {
            transform: none !important;
          }
        }
      `}</style>
    </div>
  );
}

function tickets(count: number): string {
  return `${count} ${count === 1 ? "ticket" : "tickets"}`;
}
