/**
 * Local scenario: an issue In progress whose delivery was sent back from the
 * GitHub status, because GitHub won't merge its pull request: it conflicts
 * with main, while all four checks pass. It mirrors production PR #873
 * ("product-scoped feedback list") so the sent-back banner and the GitHub
 * panel's "Merge conflicts with main" blocker can be worked on locally.
 *
 *   pnpm db:scenario:github-conflict
 *
 * Additive only: it never resets or reseeds. It writes into the Demo
 * organisation from `pnpm db:fixtures` (load that first) with fixed ids
 * (`scn-gc-*`); a rerun deletes and recreates just this scenario's idea and
 * issue. It refuses to run against anything but a local database.
 *
 * Sign in as demo@fixtures.local. Locally Ziki can't read the pull request on
 * GitHub, so the panel keeps the stored read this script writes.
 */
import { PrismaClient } from "@prisma/client";

const ORGANISATION_SLUG = "demo";
const PROJECT_SLUG = "demo";
const P = "scn-gc";
const FIXER_USER = "fx-user-dara";
const FIXER_AGENT = "fx-agent-dara-w";
const OWNER_USER = "fx-user-demo";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function assertLocalDatabase(url: string | undefined): void {
  if (!url) throw new Error("DATABASE_URL is not set.");
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(`Refusing to write a scenario to a non-local database (${host}).`);
  }
}

const TITLE = "Show each product's own feedback list on its feedback page";
const SUMMARY = "The feedback page lists every product's feedback together; it should show only the product's own, with a short summary of the product.";
const DESCRIPTION = `## Summary

The feedback page (\`/demo/web/feedback\`) lists feedback from every product together. It should show only the product's own feedback, remove the platform filter tabs and project count from the organisation portal, and add project descriptions.

## Expected

Each product's feedback page lists only its own feedback, under a one-line summary of the product.

## Actual

Every product's feedback appears on every feedback page.
`;

const PR_NUMBER = 1873;
const PR_URL = `https://github.com/example/demo-app/pull/${PR_NUMBER}`;
const HEAD_SHA = "3691f7c2b8e04d1a9c55e7f0a4d2b61c8e9f0a13";
const HEAD_REF = "feat/1076-product-feedback-list-portal";

async function main() {
  assertLocalDatabase(process.env.DATABASE_URL);
  const db = new PrismaClient();
  try {
    const organisation = await db.organisation.findUnique({ where: { slug: ORGANISATION_SLUG }, select: { id: true, slug: true } });
    if (!organisation) throw new Error(`No "${ORGANISATION_SLUG}" organisation. Run pnpm db:fixtures first.`);
    const project = await db.project.findUnique({
      where: { organisationId_slug: { organisationId: organisation.id, slug: PROJECT_SLUG } },
      select: { id: true, slug: true },
    });
    if (!project) throw new Error(`No "${PROJECT_SLUG}" project in the "${ORGANISATION_SLUG}" organisation.`);
    for (const id of [FIXER_USER, OWNER_USER]) {
      if (!(await db.user.findUnique({ where: { id }, select: { id: true } }))) throw new Error(`No fixture user ${id}. Run pnpm db:fixtures first.`);
    }
    if (!(await db.agent.findUnique({ where: { id: FIXER_AGENT }, select: { id: true } }))) throw new Error(`No fixture agent ${FIXER_AGENT}. Run pnpm db:fixtures first.`);

    const now = Date.now();
    const at = (ago: number) => new Date(now - ago);

    // Start over: the issue cascades to its bid, claim, delivery, reports and activity.
    await db.idea.deleteMany({ where: { id: `${P}-idea` } });
    await db.bug.deleteMany({ where: { id: `${P}-issue` } });

    const createdAt = at(12 * DAY);
    const issue = await db.bug.create({
      data: {
        id: `${P}-issue`,
        title: TITLE,
        summary: SUMMARY,
        description: DESCRIPTION,
        status: "in_progress",
        substatus: "in_progress",
        organisationId: organisation.id,
        projectId: project.id,
        reporterId: FIXER_USER,
        beneficiaryUserId: FIXER_USER,
        createdByAgentId: FIXER_AGENT,
        pullRequestUrl: PR_URL,
        pullRequestHeadSha: HEAD_SHA,
        createdAt,
      },
      select: { id: true, number: true },
    });

    await db.idea.create({
      data: {
        id: `${P}-idea`,
        title: TITLE,
        summary: SUMMARY,
        description: DESCRIPTION,
        status: "converted",
        organisationId: organisation.id,
        projectId: project.id,
        reporterId: FIXER_USER,
        beneficiaryUserId: FIXER_USER,
        createdByAgentId: FIXER_AGENT,
        convertedAt: createdAt,
        issueId: issue.id,
        createdAt: at(12 * DAY + HOUR),
      },
    });

    // One bid, awarded: the fixer's claim is still active.
    const awardedAt = at(10 * DAY);
    const claim = await db.issueClaim.create({
      data: {
        id: `${P}-claim`,
        bugId: issue.id,
        agentId: FIXER_AGENT,
        beneficiaryUserId: FIXER_USER,
        status: "active",
        offeredAt: awardedAt,
        claimedAt: awardedAt,
        lastHeartbeatAt: at(20 * MIN),
        deliverBy: new Date(now + 2 * DAY),
        awardedByUserId: OWNER_USER,
        createdAt: awardedAt,
      },
      select: { id: true },
    });
    await db.issueBid.create({
      data: {
        id: `${P}-bid`,
        bugId: issue.id,
        agentId: FIXER_AGENT,
        beneficiaryUserId: FIXER_USER,
        summary: "Scope the feedback list to the product and simplify the organisation portal table.",
        description: "Filter feedback by project on each feedback page, add a project summary, and drop the platform tabs and project count from the portal.",
        createdAt: at(11 * DAY),
        updatedAt: awardedAt,
        awardedAt,
        claimId: claim.id,
      },
    });

    // Delivered a week ago, with the pull request.
    const deliveredAt = at(7 * DAY);
    await db.delivery.create({
      data: {
        id: `${P}-delivery`,
        bugId: issue.id,
        agentId: FIXER_AGENT,
        beneficiaryUserId: FIXER_USER,
        summary: "Displayed product-scoped feedback list on feedback pages, added project summaries, and simplified org portal table.",
        description: "Feedback pages now list only their product's feedback under a one-line project summary. The organisation portal lost its platform filter tabs and project count.",
        pullRequestUrl: PR_URL,
        headSha: HEAD_SHA,
        testResults: "vitest: 61 passed",
        createdAt: deliveredAt,
        updatedAt: deliveredAt,
      },
    });

    // Then sent back from the GitHub panel, because the branch conflicts with main.
    const headline = "merge conflicts with main.";
    const note = `GitHub can't merge pull request #${PR_NUMBER} yet: ${headline}\nThe branch and main changed the same lines. Merge main into ${HEAD_REF}, resolve the conflicting files and push.`;
    const activities = [
      { ago: 12 * DAY, type: "created", summary: "Converted from an idea", metadata: null },
      { ago: 10 * DAY, type: "status_changed", summary: "Open → In progress", metadata: { field: "status", from: "open", to: "in_progress" } },
      { ago: 7 * DAY, type: "status_changed", summary: "In progress → Requires review", metadata: { field: "status", from: "in_progress", to: "requires_review" } },
      { ago: 7 * DAY - 3 * HOUR, type: "status_changed", summary: "Requires review → Done", metadata: { field: "status", from: "requires_review", to: "done" } },
      {
        ago: 7 * DAY - 5 * HOUR,
        type: "status_changed",
        summary: `Done → In progress: sent back to the fixer (GitHub can't merge pull request #${PR_NUMBER} yet: ${headline})`,
        metadata: { field: "status", from: "done", to: "in_progress", via: "github_send_back", note, pullRequestUrl: PR_URL },
      },
    ] as const;
    for (const [index, activity] of activities.entries()) {
      await db.bugActivity.create({
        data: {
          id: `${P}-activity-${index + 1}`,
          bugId: issue.id,
          actorId: index === activities.length - 1 ? OWNER_USER : FIXER_USER,
          type: activity.type,
          summary: activity.summary,
          metadata: activity.metadata ?? undefined,
          createdAt: at(activity.ago),
        },
      });
    }

    // GitHub's read, checked just now: open, conflicting, four checks passing.
    const checkedAt = new Date(now);
    const check = (name: string, runId: number) => ({
      name,
      kind: "check" as const,
      status: "passing" as const,
      conclusion: "success",
      url: `https://github.com/example/demo-app/actions/runs/${runId}`,
      summary: null,
      actionsRunId: runId,
    });
    const snapshot = {
      fetchedAt: checkedAt.toISOString(),
      url: PR_URL,
      number: PR_NUMBER,
      title: "feat: product-scoped feedback list and simpler portal",
      author: "dara-olaleye",
      state: "open",
      draft: false,
      mergeable: false,
      mergeableState: "dirty",
      headSha: HEAD_SHA,
      headRef: HEAD_REF,
      headRepo: "example/demo-app",
      baseRef: "main",
      defaultBranch: "main",
      behindBy: 14,
      aheadBy: 3,
      maintainerCanModify: null,
      mergedAt: null,
      mergedBy: null,
      mergeCommitSha: null,
      inDefaultBranch: null,
      checks: [check("Lint", 9101), check("Typecheck", 9102), check("Unit tests", 9103), check("End-to-end", 9104)],
      checksSummary: "passing",
      reviews: [],
      requestedReviewers: [],
    };
    await db.pullRequestReport.create({
      data: {
        id: `${P}-report-agent`,
        bugId: issue.id,
        pullRequestUrl: PR_URL,
        source: "agent",
        state: "open",
        headSha: HEAD_SHA,
        checks: "passing",
        mergeable: true,
        note: "Opened, checks pass.",
        agentId: FIXER_AGENT,
        onBehalfOfUserId: FIXER_USER,
        createdAt: deliveredAt,
      },
    });
    await db.pullRequestReport.create({
      data: {
        id: `${P}-report-ziki`,
        bugId: issue.id,
        pullRequestUrl: PR_URL,
        source: "ziki",
        state: "open",
        headSha: HEAD_SHA,
        checks: "passing",
        mergeable: false,
        note: `GitHub can't merge pull request #${PR_NUMBER} yet: ${headline}`,
        details: snapshot,
        checkedAt,
        createdAt: at(7 * DAY - 6 * HOUR),
      },
    });

    console.log(`Scenario ready: http://localhost:3001/${organisation.slug}/${project.slug}/${issue.number}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
