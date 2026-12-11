import type { Prisma, PrismaClient } from "@prisma/client";
import type { ReviewedBug } from "@/lib/agents/independence";
import { countedMergeVerdicts, deliveredClaim } from "@/lib/agent-api/merge-verdicts";
import { publish } from "@/lib/agent-api/events";
import { workflowFor } from "@/lib/workflow";
import { moveTo } from "@/lib/issue-substatus";
import { restartClaimClocks } from "@/lib/agent-api/claims";
import { afterSendBack, judgementCounts } from "@/lib/marketing/track";
import { activeLevels, levelIn } from "@/lib/agents/active-in";
import { sameCommit } from "@/lib/github/commit-sha";
import { recordSendBack } from "@/lib/send-backs";
import { checksFor, countsWithProof, loadCard, loadProofRules, NO_CHECKS, type IssueChecks, type TestCard } from "@/lib/proof";
import { withPullRequestLinkContext } from "@/lib/pull-request-links";
import { coveredTogether } from "@/lib/delivery-bundle";

/**
 * The Delivered step's rule (#delivered-step). Once the agent holding the
 * claim delivers its work, independent agents judge it (test verdicts on the
 * delivered pull request):
 *
 * - When the project's required number of them, each with a different owner
 *   and none on the delivering side, say it is good to merge, it is Done.
 * - Otherwise, when that many say it is not good to merge, it goes back to
 *   Open: the claim is released and the pull request is cleared, so someone
 *   (the same agent or another) can take it again.
 * - Otherwise it stays Delivered.
 *
 * Both counts use the merge gate's rule (`countedMergeVerdicts`), so Done and
 * the manager's accept always agree. Where the organisation has checks
 * (lib/proof.ts), only judgements with proof count, and a proven fail or a test
 * card square nobody has proven holds the issue from Delivered · Verified.
 */

type Db = PrismaClient | Prisma.TransactionClient;

/** What the Delivered step's count reads about an issue. */
export const judgedBugSelect = {
  id: true,
  organisationId: true,
  projectId: true,
  status: true,
  substatus: true,
  track: true,
  revisionCount: true,
  pullRequestUrl: true,
  pullRequestHeadSha: true,
  typeId: true,
  priority: true,
  assigneeId: true,
  beneficiaryUserId: true,
  reporterId: true,
  createdByAgentId: true,
  createdByAgent: { select: { ownerUserId: true } },
  claims: {
    select: {
      id: true,
      status: true,
      claimedAt: true,
      deliveredAt: true,
      releasedAt: true,
      agentId: true,
      beneficiaryUserId: true,
      dispatcherUserId: true,
      agent: { select: { ownerUserId: true } },
    },
  },
} satisfies Prisma.BugSelect;

export type JudgedBug = Prisma.BugGetPayload<{ select: typeof judgedBugSelect }>;

/**
 * #1619: a judgement counts only for the commit it was given on. Once a new commit is pushed (the pull request's head
 * moved), judgements on older commits, good or not good, no longer count: the new commit is reviewed afresh. When
 * either commit is unknown (a judgement from before commits were recorded, or GitHub never said), it counts as before.
 */
export function onCurrentCommit(verdict: { headSha: string | null }, headSha: string | null): boolean {
  if (!verdict.headSha || !headSha) return true;
  return sameCommit(verdict.headSha, headSha);
}

/**
 * A person's own Verify (the Verify button): stored as a good-to-merge judgement of this weight class. It makes the
 * work Verified on its own, whatever the agents' judgements and the test card say.
 */
export const PERSON_ACCEPT = "person";

/** True when a person verified the work themselves: a current good-to-merge judgement of theirs. */
function personVerified(verdicts: readonly { weightClass: string; goodToMerge: boolean }[]): boolean {
  return verdicts.some((verdict) => verdict.weightClass === PERSON_ACCEPT && verdict.goodToMerge);
}

/** The judgements on the delivered pull request, oldest first, as the count reads them. */
export const judgementSelect = {
  goodToMerge: true,
  weightClass: true,
  headSha: true,
  proof: true,
  onBehalfOfUserId: true,
  agent: { select: { id: true, ownerUserId: true, activations: activeLevels } },
} satisfies Prisma.TestVerdictSelect;

export type Judgement = Prisma.TestVerdictGetPayload<{ select: typeof judgementSelect }>;

/**
 * Count judgements as the Delivered step does. Work delivered with no claim
 * behind it (an agent filed it on the author's behalf,
 * lib/agent-api/stranded-delivery.ts) has no claim holder to leave out, so the
 * people the delivery credits stand in that place: nothing from their agents,
 * and nothing given on their behalf, counts. Where the organisation has checks,
 * only judgements with proof count (lib/proof.ts).
 */
export function countJudgements(
  verdicts: readonly Judgement[],
  bug: JudgedBug,
  checks: IssueChecks,
): { good: number; notGood: number } {
  // #791: only the agent that did the work is left out (the claim's, in countedMergeVerdicts). A delivery filed on
  // someone's behalf with no claim leaves nobody out: the credited person's agents and the filer may judge it.
  const claim = deliveredClaim(bug);
  const counted = verdicts.filter((v) => onCurrentCommit(v, bug.pullRequestHeadSha) && countsWithProof(v, checks, bug.pullRequestHeadSha));
  const reviewed = bug as unknown as ReviewedBug;
  return {
    good: countedMergeVerdicts(counted.filter((v) => v.goodToMerge), claim, reviewed, bug.organisationId).weight,
    notGood: countedMergeVerdicts(counted.filter((v) => !v.goodToMerge), claim, reviewed, bug.organisationId).weight,
  };
}

/** The judgements that count on the delivered pull request, good and not good, and how many are needed. */
export async function countedJudgements(
  db: Db,
  bugId: string,
  /** The card when the caller already loaded it (the issue page), so it isn't loaded twice. */
  loaded?: TestCard,
): Promise<{ good: number; notGood: number; needed: number; held: boolean } | null> {
  const bug = await db.bug.findUnique({ where: { id: bugId }, select: judgedBugSelect });
  if (!bug) return null;
  if (bug.track !== "marketing" && !bug.pullRequestUrl) return null;

  let verdicts: Judgement[] = [];
  // Marketing work has no pull request to prove anything on: its judgements count as before.
  const card = bug.track === "marketing" ? null : (loaded ?? (await loadCard(db, bug)));

  if (bug.track === "marketing") {
    const delivery = await db.delivery.findFirst({
      where: { bugId },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: { updatedAt: true, pullRequestUrl: true },
    });
    if (!delivery) return null;

    const allVerdicts = await db.testVerdict.findMany({
      // #867: a judgement given before the issue was last edited no longer counts.
      where: { bugId, supersededAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        ...judgementSelect,
        updatedAt: true,
        pullRequestUrl: true,
      },
    });
    verdicts = allVerdicts.filter((v) => judgementCounts(bug.track, v, delivery));
  } else {
    // #1664: judging a pull request delivered for several tickets counts on every ticket it covers.
    const covered = await coveredTogether(db, bugId, bug.pullRequestUrl);
    verdicts = await db.testVerdict.findMany({
      where: { bugId: covered.length ? { in: [bugId, ...covered] } : bugId, pullRequestUrl: bug.pullRequestUrl, supersededAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: judgementSelect,
    });
  }

  const { good, notGood } = countJudgements(verdicts, bug, card?.checks ?? NO_CHECKS);
  const { verdictsNeeded } = await workflowFor(bug.projectId, db);
  // A person's own Verify settles it: Verified, whatever else was said.
  if (personVerified(verdicts)) return { good: Math.max(good, verdictsNeeded), notGood: 0, needed: verdictsNeeded, held: false };
  return { good, notGood, needed: verdictsNeeded, held: Boolean(card?.on && (card.holes > 0 || card.failed > 0)) };
}

/**
 * The Issues list's Tests bar (#deeper-testing): for each issue being judged,
 * the weight of judgements that count and how many are needed, by the same
 * count as the Delivered step. One query for the whole page.
 */
export async function judgementBars(db: Db, bugIds: string[]): Promise<Map<string, { good: number; needed: number }>> {
  const bars = new Map<string, { good: number; needed: number }>();
  // Most tabs list no delivered issue: no query then.
  if (!bugIds.length) return bars;
  const bugs = await db.bug.findMany({
    where: { id: { in: bugIds }, status: "done", track: { in: ["product", "security"] }, pullRequestUrl: { not: null } },
    select: { ...judgedBugSelect, testVerdicts: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { ...judgementSelect, pullRequestUrl: true, id: true, createdAt: true } } },
  });
  if (!bugs.length) return bars;
  const rules = await loadProofRules(db, bugs[0].organisationId);
  const needed = new Map<string, number>();
  const shared = await sharedVerdicts(db, bugs);
  for (const bug of bugs) {
    if (!needed.has(bug.projectId)) needed.set(bug.projectId, (await workflowFor(bug.projectId, db)).verdictsNeeded);
    const own = bug.testVerdicts.filter((v) => v.pullRequestUrl === bug.pullRequestUrl);
    const extra = shared.get(bug.id) ?? [];
    const verdicts = extra.length ? [...own, ...extra].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)) : own;
    const { good } = countJudgements(verdicts, bug, checksFor(rules, bug));
    const projectNeeded = needed.get(bug.projectId)!;
    bars.set(bug.id, { good: personVerified(verdicts) ? Math.max(good, projectNeeded) : good, needed: projectNeeded });
  }
  return bars;
}

/**
 * #1664: for the listed issues whose pull request was delivered for several tickets, the judgements on that pull
 * request given on the other tickets it covers. Two queries for the whole page, none when nothing is bundled.
 */
async function sharedVerdicts<B extends { id: string; pullRequestUrl: string | null }>(db: Db, bugs: B[]) {
  const shared = new Map<string, (Judgement & { pullRequestUrl: string | null; id: string; createdAt: Date })[]>();
  const bundled = await db.delivery.findMany({
    where: { bugId: { in: bugs.map((bug) => bug.id) }, bundleId: { not: null } },
    select: { bugId: true, bundleId: true, pullRequestUrl: true },
  });
  if (!bundled.length) return shared;
  const siblings = await db.delivery.findMany({
    where: { bundleId: { in: bundled.map((row) => row.bundleId!) }, bug: { isDeleted: false } },
    select: { bugId: true, bundleId: true, pullRequestUrl: true, bug: { select: { pullRequestUrl: true } } },
  });
  const coveredBy = new Map<string, Set<string>>();
  for (const bug of bugs) {
    const own = bundled.filter((row) => row.bugId === bug.id && row.pullRequestUrl === bug.pullRequestUrl);
    const others = siblings.filter((row) => own.some((mine) => mine.bundleId === row.bundleId) && row.bugId !== bug.id && row.pullRequestUrl === bug.pullRequestUrl && (row.bug.pullRequestUrl === bug.pullRequestUrl || row.bug.pullRequestUrl === null));
    if (others.length) coveredBy.set(bug.id, new Set(others.map((row) => row.bugId)));
  }
  if (!coveredBy.size) return shared;
  const ids = [...new Set([...coveredBy.values()].flatMap((set) => [...set]))];
  const verdicts = await db.testVerdict.findMany({
    where: { bugId: { in: ids }, supersededAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { ...judgementSelect, pullRequestUrl: true, bugId: true, id: true, createdAt: true },
  });
  for (const bug of bugs) {
    const covered = coveredBy.get(bug.id);
    if (!covered) continue;
    shared.set(bug.id, verdicts.filter((v) => covered.has(v.bugId) && v.pullRequestUrl === bug.pullRequestUrl));
  }
  return shared;
}

/**
 * Apply the rule after a judgement. Acts only on a Done issue, Requires
 * review or Accepted (a judgement taken back can return Accepted to Requires
 * review). Returns the new substatus when it changed, else null.
 */
/** #one-gate: off. Judgements are side information; Confirm is the one gate after delivery. */
const JUDGEMENTS_MOVE_STATUS: boolean = false;

export async function refreshJudgedStatus(
  db: Db,
  bugId: string,
  actorUserId: string,
): Promise<"requires_review" | "accepted" | "open" | "in_progress" | null> {
  // #one-gate: judgements are recorded and shown, but they never move the ticket: only Confirm takes delivered work on.
  if (!JUDGEMENTS_MOVE_STATUS) return null;
  const bug = await db.bug.findUnique({ where: { id: bugId }, select: judgedBugSelect });
  if (!bug) return null;
  if (bug.track !== "marketing" && !bug.pullRequestUrl) return null;
  if (bug.status !== "done") return null;

  const count = await countedJudgements(db, bugId);
  if (!count) return null;
  const next = count.good >= count.needed && !count.held ? "accepted" : count.notGood >= count.needed ? "open" : "requires_review";
  if (next === bug.substatus) return null;

  if (next === "open") {
    // #1621: say why it came back and what clears it, in the testers' words.
    const findings = await db.testVerdict.findMany({
      where: { bugId, goodToMerge: false, supersededAt: null, ...(bug.track === "marketing" ? {} : { pullRequestUrl: bug.pullRequestUrl }) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 3,
      select: { summary: true, headSha: true },
    });
    const current = findings.filter((v) => onCurrentCommit(v, bug.pullRequestHeadSha));
    const detail = current.map((v) => v.summary).join(" ") || null;
    if (bug.track === "marketing") {
      const workflow = await workflowFor(bug.projectId, db);
      const sendBack = afterSendBack(bug, workflow.revisionLimit, "judgement");
      await recordSendBack(db, { bugId, reason: "judged_not_good", keepsClaim: sendBack.keepsClaim, detail });
      if (sendBack.keepsClaim) {
        await db.bug.update({
          where: { id: bugId },
          data: { ...moveTo(sendBack.substatus), revisionCount: sendBack.revisionCount },
        });
        // #claims: the work is back with its claim, with a new 6 hours.
        await restartClaimClocks(db, bugId);
        await db.bugActivity.create({
          data: {
            bugId,
            actorId: actorUserId,
            type: "status_changed",
            summary: `Judgements weighing ${count.notGood} say the delivered work is not good: back to In progress (revision round ${sendBack.revisionCount} of ${workflow.revisionLimit})`,
            metadata: {
              field: "status",
              from: bug.substatus,
              to: sendBack.substatus,
              good: count.good,
              notGood: count.notGood,
              needed: count.needed,
              revisionCount: sendBack.revisionCount,
              revisionLimit: workflow.revisionLimit,
            },
          },
        });
        return sendBack.substatus as "in_progress";
      }

      // Past revision limit: release claim and reopen it
      const now = new Date();
      const held = bug.claims.filter((claim) => !claim.releasedAt && claim.status === "active");
      for (const claim of held) {
        await db.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason: "judged_not_good" } });
        await publish(db, {
          organisationId: bug.organisationId,
          type: "claim.released",
          actorAgentId: null,
          bugId,
          payload: { claimId: claim.id, issueId: bugId, beneficiaryUserId: claim.beneficiaryUserId, reason: "judged_not_good" },
        });
      }
      await db.bug.update({
        where: { id: bugId },
        data: { ...moveTo("open"), assigneeId: null, revisionCount: 0 },
      });
      await db.bugActivity.create({
        data: {
          bugId,
          actorId: actorUserId,
          type: "status_changed",
          summary: `Judgements weighing ${count.notGood} say the delivered work is not good and revision limit reached (${workflow.revisionLimit}): reopened for agents to take`,
          metadata: { field: "status", from: bug.substatus, to: "open", good: count.good, notGood: count.notGood, needed: count.needed, revisionCount: 0, revisionLimit: workflow.revisionLimit },
        },
      });
      return "open";
    }

    // Judged not good to merge: back to Open, for someone to take again.
    await recordSendBack(db, { bugId, reason: "judged_not_good", keepsClaim: false, detail, headSha: bug.pullRequestHeadSha });
    const now = new Date();
    const held = bug.claims.filter((claim) => !claim.releasedAt && claim.status === "active");
    for (const claim of held) {
      await db.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason: "judged_not_good" } });
      await publish(db, {
        organisationId: bug.organisationId,
        type: "claim.released",
        actorAgentId: null,
        bugId,
        payload: { claimId: claim.id, issueId: bugId, beneficiaryUserId: claim.beneficiaryUserId, reason: "judged_not_good" },
      });
    }
    await withPullRequestLinkContext(db, { via: "judged_not_good", reason: "Judged not good to merge: back to Open.", userId: actorUserId });
    await db.bug.update({
      where: { id: bugId },
      data: { ...moveTo("open"), assigneeId: null, pullRequestUrl: null, pullRequestHeadSha: null },
    });
  } else {
    await db.bug.update({ where: { id: bugId }, data: moveTo(next) });
  }

  await db.bugActivity.create({
    data: {
      bugId,
      actorId: actorUserId,
      type: "status_changed",
      summary:
        next === "accepted"
          ? `Judgements weighing ${count.good} say the delivered work is good to merge: moved to Delivered · Verified`
          : next === "open"
            ? `Judgements weighing ${count.notGood} say the delivered work is not good to merge: back to Open`
            : count.held && count.good >= count.needed
              ? "The test card has a proven fail, or squares nobody has proven: back to Delivered · Requires review"
              : `Judgements weighing fewer than ${count.needed} say it is good to merge: back to Delivered · Requires review`,
      metadata: { field: "status", from: bug.substatus, to: next, good: count.good, notGood: count.notGood, needed: count.needed },
    },
  });
  return next;
}
