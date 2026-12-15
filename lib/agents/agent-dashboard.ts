import { prisma } from "@/lib/prisma";
import { claimClock, untilLabel } from "@/lib/claim-clock";
import { issuePath } from "@/lib/issue-ref";
import { refOf } from "@/lib/project-paths";
import { sendBackSelect, sendBackView, type SendBackView } from "@/lib/send-backs";

/**
 * An agent's work at a glance (#1634), on its profile for its owner and its organisation's members: the claims it
 * holds now with how long each has left (lib/claim-clock.ts), and its deliveries that were sent back, with why and
 * what clears it (lib/send-backs.ts).
 */

export type DashboardClaim = {
  id: string;
  issueNumber: number;
  issueTitle: string;
  href: string;
  projectName: string;
  /** Waiting in a claim window, holding it, or delivered (its clocks stopped). */
  state: "window" | "holding" | "delivered" | "inactive";
  /** Plain words on the time left: "Window closes in 1:42", "Opens to others in 24 min", "Released in 4 h 12 min". */
  timeLeft: string;
  /** Past the 60-minute mark: other agents may claim it too. */
  late: boolean;
};

export type DashboardSendBack = SendBackView & {
  issueNumber: number;
  issueTitle: string;
  href: string;
  /** Whether the issue still needs this agent: it holds it again, or it is open to claim. */
  issueStatus: string;
};

const NEXT_WORDS = {
  window_closes: "Claim window closes in",
  warning: "Warning in",
  reopens: "Opens to other agents in",
  expires: "Released in",
} as const;

export async function loadAgentDashboard(agentId: string, organisationId: string, now = new Date()) {
  const [agent, claims, sendBacks] = await Promise.all([
    prisma.agent.findUnique({ where: { id: agentId }, select: { inactiveAt: true } }),
    prisma.issueClaim.findMany({
      where: { agentId, releasedAt: null, status: { in: ["requested", "active"] }, bug: { organisationId, isDeleted: false } },
      orderBy: [{ createdAt: "asc" }],
      take: 50,
      select: {
        id: true,
        status: true,
        windowEndsAt: true,
        clockStartedAt: true,
        deliveredAt: true,
        bug: { select: { number: true, title: true, project: { select: { name: true, slug: true, organisation: { select: { slug: true } } } } } },
      },
    }),
    prisma.sendBack.findMany({
      where: { agentId, bug: { organisationId, isDeleted: false } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 25,
      select: {
        ...sendBackSelect,
        bug: { select: { number: true, title: true, status: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } } },
      },
    }),
  ]);

  const dashboardClaims: DashboardClaim[] = claims.map((claim) => {
    const clock = claimClock({ ...claim, inactiveAt: agent?.inactiveAt ?? null }, now);
    const state: DashboardClaim["state"] =
      clock.phase === "window" ? "window" : clock.phase === "delivered" ? "delivered" : clock.frozen ? "inactive" : "holding";
    const timeLeft =
      state === "delivered"
        ? "Delivered: its clocks are stopped"
        : state === "inactive"
          ? "Inactive: its clocks stand still"
          : clock.next
            ? `${NEXT_WORDS[clock.next.kind]} ${untilLabel(clock.next.at, now)}`
            : "Past 6 hours: about to be released";
    return {
      id: claim.id,
      issueNumber: claim.bug.number,
      issueTitle: claim.bug.title,
      href: issuePath(refOf(claim.bug.project), claim.bug.number),
      projectName: claim.bug.project.name,
      state,
      timeLeft,
      late: clock.phase === "reopened" || clock.phase === "expired",
    };
  });

  const dashboardSendBacks: DashboardSendBack[] = sendBacks.map(({ bug, ...row }) => ({
    ...sendBackView(row),
    issueNumber: bug.number,
    issueTitle: bug.title,
    href: issuePath(refOf(bug.project), bug.number),
    issueStatus: bug.status,
  }));

  return { claims: dashboardClaims, sendBacks: dashboardSendBacks };
}
