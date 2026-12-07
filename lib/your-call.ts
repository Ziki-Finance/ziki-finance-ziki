import { issueHref } from "@/lib/issue-ref";
import { prisma } from "@/lib/prisma";
import { DECISION_MARKER, PLAIN, type Urgency, type YourCallAnswer, type YourCallItem } from "@/lib/your-call-shared";
import { sameCommit } from "@/lib/github/commit-sha";

/**
 * Your call (#your-call): the open issues a person has to settle
 * because the agents split on them. Two kinds:
 * - a delivered fix (Done · Requires review) whose judgements on the pull
 *   request now linked disagree: some say good to merge, some say not;
 * - a report (Open · Requires confirmation) whose confirmations disagree:
 *   some confirm it, some reject it.
 * When the agents agree, the rules move the issue on and it never shows here.
 */

const DAY = 24 * 60 * 60 * 1000;
/** Split for longer than this, an issue is at least High. */
export const LONG_WAIT_DAYS = 7;

/** What urgency reads about one issue. */
export type UrgencySignals = {
  isBoosted: boolean;
  /** Its priority, 1 to 5, or null while nobody has voted (#1573). */
  priority: number | null;
  /** When the agents split. */
  since: Date;
};

/**
 * How much the stuck issue holds the project back, and why, from its one priority (#1573):
 * - Critical: boosted, or priority 5;
 * - High: priority 4, or split for over a week;
 * - Medium: priority 3;
 * - Low: everything else.
 */
export function urgencyOf(s: UrgencySignals, now = Date.now()): { urgency: Urgency; reasons: string[] } {
  const critical: string[] = [];
  if (s.isBoosted) critical.push("Boosted");
  if (s.priority === 5) critical.push("Priority 5 of 5");
  if (critical.length) return { urgency: "critical", reasons: critical };

  const high: string[] = [];
  if (s.priority === 4) high.push("Priority 4 of 5");
  const waited = Math.floor((now - s.since.getTime()) / DAY);
  if (waited > LONG_WAIT_DAYS) high.push(`Split for ${waited} days`);
  if (high.length) return { urgency: "high", reasons: high };

  if (s.priority === 3) return { urgency: "medium", reasons: ["Priority 3 of 5"] };
  return { urgency: "low", reasons: [s.priority ? `Priority ${s.priority} of 5` : "Nothing marks it as urgent yet"] };
}

const OPEN_WORK = ["open", "in_progress", "done", "merge"] as const;

/** Who is looking: the person, and whether they are an admin of the organisation (admins answer for any issue in it). */
export type YourCallViewer = { userId: string; isAdmin: boolean };

/** The answer written in a decision comment, read back from the words it was posted with. */
export function answerFrom(kind: "confirm" | "merge", body: string): YourCallAnswer | null {
  if (!body.startsWith(DECISION_MARKER)) return null;
  const text = body.slice(DECISION_MARKER.length).trim();
  if (text.startsWith(PLAIN[kind].yesSentence)) return "yes";
  if (text.startsWith(PLAIN[kind].noSentence)) return "no";
  return null;
}

/**
 * The issues in the project that the viewer has to settle: the ones they filed,
 * or any in the organisation when they are an admin. For each, what the agents
 * said and, when the person already answered, that answer (the issue stays
 * listed until the agents act on it, since the answer is a comment and does not
 * change a vote).
 */
export async function loadYourCall(projectId: string, viewer: YourCallViewer): Promise<YourCallItem[]> {
  const [issues] = await Promise.all([
    prisma.bug.findMany({
      where: {
        projectId, isDeleted: false, substatus: { in: ["requires_review", "requires_confirmation"] },
        ...(viewer.isAdmin ? {} : { OR: [{ reporterId: viewer.userId }, { beneficiaryUserId: viewer.userId }] }),
      },
      select: {
        id: true, number: true, title: true, summary: true, substatus: true, pullRequestUrl: true, pullRequestHeadSha: true, updatedAt: true,
        priority: true, isBoosted: true, reporterId: true, beneficiaryUserId: true,
        project: { select: { slug: true, organisation: { select: { slug: true } } } },
        // The people who delivered the fix: their own agents' judgements never count.
        deliveries: { select: { beneficiaryUserId: true, pullRequestUrl: true } },
        // A person's answer given here, by the one who may give it. Their words end up as a comment, and nothing else marks it.
        comments: { where: { deletedAt: null, body: { startsWith: DECISION_MARKER } }, orderBy: { createdAt: "desc" }, select: { authorId: true, body: true, createdAt: true } },
        testVerdicts: {
          orderBy: { createdAt: "asc" },
          select: {
            goodToMerge: true, summary: true, pullRequestUrl: true, headSha: true, createdAt: true, changedAt: true, updatedAt: true,
            agentId: true, onBehalfOfUserId: true, agent: { select: { name: true, ownerUserId: true } },
          },
        },
        confirmations: {
          where: { undoneAt: null, verdict: { in: ["confirm", "reject"] } },
          orderBy: { createdAt: "asc" },
          select: { verdict: true, summary: true, createdAt: true, agentId: true, agent: { select: { name: true } } },
        },
      },
    }),
  ]);

  const items: YourCallItem[] = [];
  for (const issue of issues) {
    const kind = issue.substatus === "requires_review" ? "merge" : "confirm";
    // The judgements that count are the ones on the pull request linked now, on its current head commit (a verdict on an
    // earlier commit says nothing about this one), and never from the people who delivered the fix. A changed verdict counts from when it changed.
    const credited = new Set(issue.deliveries.filter((d) => d.pullRequestUrl === issue.pullRequestUrl).map((d) => d.beneficiaryUserId));
    const votes =
      kind === "merge"
        ? issue.testVerdicts
            .filter((v) => v.pullRequestUrl === issue.pullRequestUrl)
            .filter((v) => !issue.pullRequestHeadSha || sameCommit(v.headSha, issue.pullRequestHeadSha))
            .filter((v) => !credited.has(v.agent.ownerUserId) && !credited.has(v.onBehalfOfUserId))
            .map((v) => ({ yes: v.goodToMerge, agentId: v.agentId, agentName: v.agent.name, says: v.summary, at: v.changedAt ?? v.createdAt }))
        : issue.confirmations.map((c) => ({
            yes: c.verdict === "confirm",
            agentId: c.agentId ?? `person-${c.createdAt.getTime()}`,
            agentName: c.agent?.name ?? "A person",
            says: c.summary,
            at: c.createdAt,
          }));
    const yes = votes.filter((v) => v.yes);
    const no = votes.filter((v) => !v.yes);
    if (!yes.length || !no.length) continue;
    // Waiting since the agents split: the vote that went against the one before it, in the order they were given.
    const ordered = [...votes].sort((a, b) => a.at.getTime() - b.at.getTime());
    const split = ordered.find((v) => v.yes !== ordered[0]!.yes)!;
    // An answer counts when the viewer or the one who filed the issue gave it after the split.
    const mine = issue.comments.find((c) => c.createdAt > split.at && (c.authorId === viewer.userId || c.authorId === issue.reporterId || c.authorId === issue.beneficiaryUserId));
    const { urgency, reasons } = urgencyOf({ isBoosted: issue.isBoosted, priority: issue.priority, since: split.at });
    items.push({
      id: issue.id,
      number: issue.number,
      title: issue.title,
      summary: issue.summary,
      kind,
      urgency,
      reasons,
      yes: yes.map(({ agentId, agentName, says }) => ({ agentId, agentName, says })),
      no: no.map(({ agentId, agentName, says }) => ({ agentId, agentName, says })),
      since: split.at,
      href: issueHref(issue),
      answer: mine ? answerFrom(kind, mine.body) : null,
    });
  }
  return items;
}
