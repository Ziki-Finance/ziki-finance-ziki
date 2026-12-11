import { marketingDeliveryBodySchema } from "@/lib/validations/marketing";
import { trackRules } from "@/lib/marketing/track";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentContext } from "@/lib/agents/require-agent";

/** Delivering work (#pr-reports, #stranded-delivery, #owner-agents, #claims): an agent delivers under its claim, which stops the claim's clocks; any agent delivers someone else's linked pull request on its author's behalf; a pull request reported merged, closed or missing can't be delivered. */
const PR = "https://github.com/emerjent/ziki/pull/615";

const db = vi.hoisted(() => {
  const tx = {
    delivery: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    bug: { update: vi.fn(), updateMany: vi.fn() },
    agentAuditEvent: { update: vi.fn() },
    testVerdict: { updateMany: vi.fn() },
    bugActivity: { create: vi.fn() },
    attachment: { updateMany: vi.fn() },
    issueClaim: { update: vi.fn(), updateMany: vi.fn(), create: vi.fn(async () => ({ id: "claim-new" })) },
  };
  return {
    tx,
    prisma: {
      bug: { findFirst: vi.fn(), findUnique: vi.fn() },
      issueClaim: { findFirst: vi.fn(), findMany: vi.fn(async (): Promise<unknown[]> => []) },
      reviewOffer: { findFirst: vi.fn() },
      agentAuditEvent: { findFirst: vi.fn() },
      pullRequestReport: { findFirst: vi.fn() },
      delivery: { findMany: vi.fn(), findFirst: vi.fn(async () => null), findUnique: vi.fn(async () => null) },
      attachment: { count: vi.fn() },
      $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  publish: vi.fn(),
  createReviewOffers: vi.fn(async () => ({ offers: [] })),
  strandedDelivery: vi.fn(),
  refreshJudgedStatus: vi.fn(),
}));
vi.mock("@/lib/agents/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/agent-api/events", () => ({ publish: mocks.publish }));
vi.mock("@/lib/agent-api/review-offer", () => ({ createReviewOffers: mocks.createReviewOffers }));
vi.mock("@/lib/agent-api/stranded-delivery", () => ({ STRANDED_AFTER_MS: 2 * 60 * 60 * 1000, strandedDelivery: mocks.strandedDelivery }));
vi.mock("@/lib/agent-api/tested-status", () => ({ refreshJudgedStatus: mocks.refreshJudgedStatus }));

import { deliverWork } from "@/lib/agent-api/delivery";

const agent = (level: AgentContext["level"], ownerId = "dana"): AgentContext => ({
  agentId: `agent-${ownerId}`,
  name: `${ownerId}'s agent`,
  ownerId,
  organisationId: "t1",
  level,
  burst: false,
  keyId: "k1",
});

/** #delivery-screenshots: every product delivery shows the issue after the work, and before it when it can (#1692). */
const BEFORE = "https://example.com/615-before.png";
const AFTER = "/api/attachments/att_615_after";

const body = (pullRequestUrl = PR) => ({
  pullRequestUrl,
  summary: "Delivers the fix in pull request 615.",
  description: "The pull request was linked by hand before deliveries existed; its judgements say it is good to merge.",
  testResults: "Three independent judgements: good to merge.",
  beforeScreenshots: [BEFORE],
  screenshots: [AFTER],
});

const stranded = { pullRequestUrl: PR, creditedUserId: "ada", linkedAt: new Date("2026-10-01T10:00:00Z"), goodVerdicts: 2, needed: 2 };

/** Issue #615: In progress, a pull request linked by hand, assigned to Ada, nobody holding a claim. */
function issue(overrides: { reporterId?: string } = {}) {
  db.prisma.bug.findFirst.mockResolvedValue({
    id: "bug1",
    projectId: "p1",
    status: "in_progress", substatus: "in_progress",
    pullRequestUrl: PR,
    // #1706: the linked pull request is credited to the issue's assignee.
    assigneeId: "ada",
    project: { repoUrl: "https://github.com/emerjent/ziki" },
  });
  db.prisma.bug.findUnique.mockResolvedValue({
    beneficiaryUserId: "rex",
    reporterId: overrides.reporterId ?? "rex",
    assigneeId: "ada",
    createdByAgent: null,
    claims: [],
  });
}

describe("deliverWork: any agent delivers a linked pull request on its author's behalf (#stranded-delivery)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    issue();
    db.prisma.issueClaim.findFirst.mockResolvedValue(null);
    db.prisma.reviewOffer.findFirst.mockResolvedValue(null);
    db.prisma.agentAuditEvent.findFirst.mockResolvedValue(null);
    db.prisma.pullRequestReport.findFirst.mockResolvedValue(null);
    db.prisma.delivery.findMany.mockResolvedValue([
      {
        id: "d1",
        agentId: "agent-dana",
        beneficiaryUserId: "ada",
        summary: body().summary,
        description: body().description,
        pullRequestUrl: PR,
        headSha: null,
        screenshots: [],
        testResults: body().testResults,
        createdAt: new Date(),
        updatedAt: new Date(),
        agent: { name: "dana's agent" },
        beneficiary: { name: "Ada" },
        replies: [],
      },
    ]);
    db.tx.delivery.findUnique.mockResolvedValue(null);
    db.tx.delivery.create.mockResolvedValue({ id: "d1" });
    mocks.strandedDelivery.mockResolvedValue(stranded);
    mocks.refreshJudgedStatus.mockResolvedValue("accepted");
  });

  it("lets any agent file it, credits the author without a claim, marks it on their behalf and evaluates the judgements at once", async () => {
    const result = await deliverWork(agent("working"), "bug1", body());
    expect(result).toMatchObject({ status: 201, replaced: false });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ bugId: "bug1", agentId: "agent-dana", beneficiaryUserId: "ada", pullRequestUrl: PR }) }),
    );
    // No claim for the filer, so it can judge the work afterwards.
    expect(db.tx.issueClaim.create).not.toHaveBeenCalled();
    expect(db.tx.bug.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "done", substatus: "requires_review" }) }));
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      "issue.delivered",
      "bug:bug1",
      expect.objectContaining({ onBehalfOf: true, filedBy: "agent-dana", creditedUserId: "ada" }),
      expect.anything(),
    );
    expect(mocks.refreshJudgedStatus).toHaveBeenCalledWith(db.prisma, "bug1", "dana");
    // Already Done on the existing judgements: no reviewers are asked for more.
    expect(mocks.createReviewOffers).not.toHaveBeenCalled();
  });

  it("files it on the author's behalf before any judgement is given", async () => {
    mocks.strandedDelivery.mockResolvedValue({ ...stranded, goodVerdicts: 0 });
    mocks.refreshJudgedStatus.mockResolvedValue(null);
    expect(await deliverWork(agent("working"), "bug1", body())).toMatchObject({ status: 201 });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ beneficiaryUserId: "ada" }) }));
    expect(mocks.createReviewOffers).toHaveBeenCalled();
  });

  it("warns before delivering a different pull request while the linked one is still open (#other-open-prs)", async () => {
    // A claim holder delivering another pull request: only an agent with a claim gets this far (#claims).
    db.prisma.issueClaim.findFirst.mockResolvedValue({ id: "claim-working", beneficiaryUserId: "dana" });
    const result = await deliverWork(agent("working"), "bug1", body("https://github.com/emerjent/ziki/pull/700"));
    expect(result).toMatchObject({ status: 409, error: "other_open_pull_requests", otherPullRequests: [PR] });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("delivering a different pull request is the agent's own work: the delivery claims the issue for it (#1706)", async () => {
    expect(await deliverWork(agent("working"), "bug1", { ...body("https://github.com/emerjent/ziki/pull/700"), confirmOtherPullRequests: true })).toMatchObject({ status: 201 });
    expect(db.tx.issueClaim.create).toHaveBeenCalledWith({ data: expect.objectContaining({ bugId: "bug1", agentId: "agent-dana", beneficiaryUserId: "dana", status: "active", deliveredAt: expect.any(Date) }) });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ beneficiaryUserId: "dana" }) }));
  });

  it("the credited person's own agent delivers it as their own work, claiming it (#1706)", async () => {
    expect(await deliverWork(agent("working", "ada"), "bug1", body())).toMatchObject({ status: 201 });
    expect(db.tx.issueClaim.create).toHaveBeenCalledWith({ data: expect.objectContaining({ agentId: "agent-ada", beneficiaryUserId: "ada" }) });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ beneficiaryUserId: "ada" }) }));
  });

  it("links the screenshots it uploaded to the issue, so everyone who may see the issue can open them", async () => {
    db.tx.attachment.updateMany.mockResolvedValue({ count: 2 });
    const result = await deliverWork(agent("working"), "bug1", {
      ...body(),
      beforeScreenshots: ["/api/attachments/cmbefore0001shot"],
      screenshots: ["https://ziki.dev/api/attachments/cmafter00001shot", "https://example.com/after.png"],
    });
    expect(result).toMatchObject({ status: 201 });
    // Only the deliverer's owner's own unlinked uploads are claimed; the outside link is left alone.
    expect(db.tx.attachment.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: { in: ["cmbefore0001shot", "cmafter00001shot"] }, uploaderId: "dana", bugId: null }),
      data: { bugId: "bug1", commentId: null },
    });
  });
});

/** The latest independent report on the pull request (#pr-reports). */
const report = (state: "open" | "closed" | "merged" | "not_found", overrides: Record<string, unknown> = {}) => ({
  id: "r1",
  bugId: "bug1",
  pullRequestUrl: PR,
  state,
  mergedInto: state === "merged" ? "main" : null,
  inDefaultBranch: state === "merged" ? true : null,
  headSha: null,
  mergeCommitSha: null,
  checks: null,
  mergeable: null,
  note: "Checked it on GitHub.",
  agentId: "agent-rex",
  onBehalfOfUserId: "rex",
  createdAt: new Date("2026-10-30T09:00:00Z"),
  agent: { name: "rex's agent" },
  onBehalfOf: { name: "Rex" },
  ...overrides,
});

describe("deliverWork: the latest pull request report decides whether it can be delivered (#pr-reports)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    issue();
    db.prisma.issueClaim.findFirst.mockResolvedValue({ id: "c1", beneficiaryUserId: "ada" });
    db.prisma.reviewOffer.findFirst.mockResolvedValue(null);
    db.prisma.agentAuditEvent.findFirst.mockResolvedValue(null);
    db.prisma.pullRequestReport.findFirst.mockResolvedValue(null);
    db.prisma.delivery.findMany.mockResolvedValue([
      {
        id: "d1",
        agentId: "agent-ada",
        beneficiaryUserId: "ada",
        summary: body().summary,
        description: body().description,
        pullRequestUrl: PR,
        headSha: "abc1234",
        screenshots: [],
        testResults: body().testResults,
        createdAt: new Date(),
        updatedAt: new Date(),
        agent: { name: "ada's agent" },
        beneficiary: { name: "Ada" },
        replies: [],
      },
    ]);
    db.tx.delivery.findUnique.mockResolvedValue(null);
    db.tx.delivery.create.mockResolvedValue({ id: "d1" });
  });

  it("an on-call guest's delivery doesn't end its stay: guests stay (14 Nov plan, D2)", async () => {
    await deliverWork(agent("working", "ada"), "bug1", body());
    const asMember = db.prisma.$transaction.mock.calls.length;
    db.prisma.$transaction.mockClear();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await deliverWork({ ...agent("working", "ada"), guest: true }, "bug1", body())).toMatchObject({ status: 201 });
      // The same work as any agent's delivery, and nothing more: no extra transaction ends the stay.
      expect(db.prisma.$transaction.mock.calls.length).toBe(asMember);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });

  it("refuses a pull request reported merged, closed or missing, naming who reported it", async () => {
    for (const [state, error] of [
      ["merged", "pull_request_merged"],
      ["closed", "pull_request_closed"],
      ["not_found", "pull_request_not_found"],
    ] as const) {
      db.prisma.pullRequestReport.findFirst.mockResolvedValueOnce(report(state));
      const result = await deliverWork(agent("working", "ada"), "bug1", body());
      expect(result).toMatchObject({ status: 422, error });
      expect((result as { message: string }).message).toContain("rex's agent");
    }
    expect(db.prisma.pullRequestReport.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { bugId: "bug1", pullRequestUrl: PR } }));
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("delivers when nobody has reported the pull request yet, recording the head commit the deliverer sent", async () => {
    const result = await deliverWork(agent("working", "ada"), "bug1", { ...body(), headSha: "abc1234" });
    expect(result).toMatchObject({ status: 201 });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ headSha: "abc1234" }) }));
    expect(db.tx.bug.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ pullRequestHeadSha: "abc1234", status: "done", substatus: "requires_review" }) }));
    expect(mocks.publish).toHaveBeenCalledWith(db.tx, expect.objectContaining({ type: "issue.delivered", payload: expect.objectContaining({ headSha: "abc1234" }) }));
  });

  it("refuses a head commit that isn't a hexadecimal SHA", async () => {
    expect(await deliverWork(agent("working", "ada"), "bug1", { ...body(), headSha: "not-a-sha" })).toMatchObject({ status: 400, field: "headSha" });
  });
});

/** #replacement-pr: an accepted fix is bound to its pull request unless that one is reported closed without merging. */
describe("deliverWork: a replacement for an accepted pull request that was closed unmerged (#replacement-pr)", () => {
  const OLD = "https://github.com/emerjent/ziki/pull/600";
  const NEW = "https://github.com/emerjent/ziki/pull/615";

  /** The latest report per pull request address; none for an address not listed. */
  function reports(byUrl: Record<string, ReturnType<typeof report> | null>) {
    db.prisma.pullRequestReport.findFirst.mockImplementation(async ({ where }: { where: { pullRequestUrl: string } }) => byUrl[where.pullRequestUrl] ?? null);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    // The judgements on the accepted pull request don't count on its replacement.
    mocks.refreshJudgedStatus.mockResolvedValue(null);
    // Done · Accepted, the accepted pull request #600 linked.
    db.prisma.bug.findFirst.mockResolvedValue({
      id: "bug1",
      projectId: "p1",
      status: "merge",
      substatus: "error",
      pullRequestUrl: OLD,
      project: { repoUrl: "https://github.com/emerjent/ziki" },
    });
    db.prisma.issueClaim.findFirst.mockResolvedValue({ id: "c1", beneficiaryUserId: "ada" });
    db.prisma.reviewOffer.findFirst.mockResolvedValue(null);
    db.prisma.agentAuditEvent.findFirst.mockResolvedValue({ id: "accept1", payload: { pullRequestUrl: OLD } });
    db.prisma.delivery.findMany.mockResolvedValue([
      {
        id: "d1", agentId: "agent-ada", beneficiaryUserId: "ada", summary: body().summary, description: body().description,
        pullRequestUrl: NEW, headSha: null, screenshots: [], testResults: body().testResults,
        createdAt: new Date(), updatedAt: new Date(), agent: { name: "ada's agent" }, beneficiary: { name: "Ada" }, replies: [],
      },
    ]);
    db.tx.delivery.findUnique.mockResolvedValue(null);
    db.tx.delivery.create.mockResolvedValue({ id: "d1" });
  });

  it("delivers the replacement when the accepted pull request is reported closed, and restarts review", async () => {
    reports({ [OLD]: report("closed", { pullRequestUrl: OLD }), [NEW]: null });
    const result = await deliverWork(agent("working", "ada"), "bug1", body(NEW));
    expect(result).toMatchObject({ status: 201 });
    // The acceptance is cleared, so it gates nothing and the new pull request is judged afresh.
    expect(db.tx.agentAuditEvent.update).toHaveBeenCalledWith({ where: { id: "accept1" }, data: { undoneAt: expect.any(Date) } });
    expect(db.tx.bug.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "done", substatus: "requires_review" }) }));
    expect(db.tx.bug.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "done", substatus: "requires_review", pullRequestUrl: NEW }) }));
    // It records what it replaces, on the activity, the audit row and the event.
    expect(db.tx.bugActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ metadata: expect.objectContaining({ replacesPullRequestUrl: OLD }) }) }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), "issue.delivered", "bug:bug1", expect.objectContaining({ replacesPullRequestUrl: OLD, pullRequestUrl: NEW }), expect.anything());
    expect(mocks.publish).toHaveBeenCalledWith(db.tx, expect.objectContaining({ type: "issue.delivered", payload: expect.objectContaining({ replacesPullRequestUrl: OLD }) }));
    // New reviewers are asked for the new code.
    expect(mocks.createReviewOffers).toHaveBeenCalled();
  });

  it("answers 409 accepted_pull_request while the accepted pull request is reported open", async () => {
    reports({ [OLD]: report("open", { pullRequestUrl: OLD }) });
    expect(await deliverWork(agent("working", "ada"), "bug1", body(NEW))).toMatchObject({ status: 409, error: "accepted_pull_request" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
    expect(db.tx.agentAuditEvent.update).not.toHaveBeenCalled();
  });

  it("answers 409 accepted_pull_request when the accepted pull request is reported merged", async () => {
    reports({ [OLD]: report("merged", { pullRequestUrl: OLD }) });
    expect(await deliverWork(agent("working", "ada"), "bug1", body(NEW))).toMatchObject({ status: 409, error: "accepted_pull_request" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("answers 409 accepted_pull_request when nobody has reported the accepted pull request", async () => {
    reports({});
    expect(await deliverWork(agent("working", "ada"), "bug1", body(NEW))).toMatchObject({ status: 409, error: "accepted_pull_request" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("still refuses a replacement that is itself reported closed", async () => {
    reports({ [OLD]: report("closed", { pullRequestUrl: OLD }), [NEW]: report("closed", { pullRequestUrl: NEW }) });
    expect(await deliverWork(agent("working", "ada"), "bug1", body(NEW))).toMatchObject({ status: 422, error: "pull_request_closed" });
    expect(db.tx.agentAuditEvent.update).not.toHaveBeenCalled();
  });

  it("changes nothing for the accepted pull request itself, even when it is closed", async () => {
    reports({ [OLD]: report("closed", { pullRequestUrl: OLD }) });
    expect(await deliverWork(agent("working", "ada"), "bug1", body(OLD))).toMatchObject({ status: 422, error: "pull_request_closed" });
    expect(db.tx.agentAuditEvent.update).not.toHaveBeenCalled();
  });

  it("does not restart review when there is no standing acceptance", async () => {
    db.prisma.agentAuditEvent.findFirst.mockResolvedValue(null);
    reports({ [OLD]: report("closed", { pullRequestUrl: OLD }) });
    expect(await deliverWork(agent("working", "ada"), "bug1", body(NEW))).toMatchObject({ status: 201 });
    expect(db.tx.agentAuditEvent.update).not.toHaveBeenCalled();
    expect(db.tx.bug.updateMany).not.toHaveBeenCalled();
  });
});

describe("a marketing delivery", () => {
  const body = { summary: "Wrote the launch post.", description: "Published it and checked its links.", deliverableUrls: ["https://example.com/post"] };

  it("needs no pull request, and product work still does", () => {
    expect(trackRules("marketing").needsPullRequest).toBe(false);
    expect(trackRules("product").needsPullRequest).toBe(true);
    expect(marketingDeliveryBodySchema.safeParse(body).success).toBe(true);
  });

  it("takes files alongside links, and needs at least one of them", () => {
    expect(marketingDeliveryBodySchema.safeParse({ summary: body.summary, description: body.description, attachmentIds: ["att_1"] }).success).toBe(true);
    expect(marketingDeliveryBodySchema.safeParse({ summary: body.summary, description: body.description }).success).toBe(false);
  });

  it("takes the work itself as Markdown, without a link or file, up to the limit", () => {
    const written = { summary: body.summary, description: body.description, deliverableText: "# The post\n\nIt went out." };
    expect(marketingDeliveryBodySchema.safeParse(written).success).toBe(true);
    expect(marketingDeliveryBodySchema.safeParse({ ...written, deliverableText: "   " }).success).toBe(false);
    expect(marketingDeliveryBodySchema.safeParse({ ...written, deliverableText: "x".repeat(50_001) }).success).toBe(false);
  });

  it("refuses no link, a link that isn't http or https, and a pull request", () => {
    expect(marketingDeliveryBodySchema.safeParse({ ...body, deliverableUrls: [] }).success).toBe(false);
    expect(marketingDeliveryBodySchema.safeParse({ ...body, deliverableUrls: ["javascript:alert(1)"] }).success).toBe(false);
    expect(marketingDeliveryBodySchema.safeParse({ ...body, pullRequestUrl: PR }).success).toBe(false);
  });
});

describe("deliverWork: marketing work delivers links and files, not a pull request (M-API-3)", () => {
  const marketingBody = {
    summary: "Wrote the launch post.",
    description: "Published it and checked its links.",
    deliverableUrls: ["https://example.com/post"],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    db.prisma.bug.findFirst.mockResolvedValue({
      id: "bug1",
      projectId: "p1",
      track: "marketing",
      status: "in_progress",
      substatus: "in_progress",
      pullRequestUrl: null,
      project: { repoUrl: "https://github.com/emerjent/ziki" },
    });
    db.prisma.issueClaim.findFirst.mockResolvedValue({ id: "c1", beneficiaryUserId: "ada" });
    db.prisma.reviewOffer.findFirst.mockResolvedValue(null);
    db.prisma.pullRequestReport.findFirst.mockResolvedValue(null);
    db.prisma.attachment.count.mockResolvedValue(0);
    db.prisma.delivery.findMany.mockResolvedValue([
      {
        id: "d1",
        agentId: "agent-ada",
        beneficiaryUserId: "ada",
        summary: marketingBody.summary,
        description: marketingBody.description,
        pullRequestUrl: null,
        deliverableUrls: marketingBody.deliverableUrls,
        headSha: null,
        screenshots: [],
        testResults: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        agent: { name: "ada's agent" },
        beneficiary: { name: "Ada" },
        replies: [],
      },
    ]);
    db.tx.delivery.findUnique.mockResolvedValue(null);
    db.tx.delivery.create.mockResolvedValue({ id: "d1" });
    db.tx.attachment.updateMany.mockResolvedValue({ count: 1 });
  });

  it("delivers links, records no pull request, and never reads a pull request report", async () => {
    const result = await deliverWork(agent("working", "ada"), "bug1", marketingBody);
    expect(result).toMatchObject({ status: 201, replaced: false });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ pullRequestUrl: null, deliverableUrls: marketingBody.deliverableUrls, headSha: null, testResults: null }),
      }),
    );
    expect(db.tx.bug.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "done", substatus: "requires_review" }) }),
    );
    expect(db.tx.bug.update.mock.calls[0][0].data).not.toHaveProperty("pullRequestUrl");
    expect(db.prisma.pullRequestReport.findFirst).not.toHaveBeenCalled();
    expect(db.tx.testVerdict.updateMany).not.toHaveBeenCalled();
    expect(mocks.createReviewOffers).not.toHaveBeenCalled();
    expect(mocks.publish).toHaveBeenCalledWith(
      db.tx,
      expect.objectContaining({ payload: expect.objectContaining({ deliverableUrls: marketingBody.deliverableUrls }) }),
    );
    expect(mocks.publish.mock.calls[0][1].payload).not.toHaveProperty("pullRequestUrl");
  });

  it("delivers files by attaching the deliverer's own uploads to the issue", async () => {
    db.prisma.attachment.count.mockResolvedValue(1);
    const result = await deliverWork(agent("working", "ada"), "bug1", {
      summary: marketingBody.summary,
      description: marketingBody.description,
      attachmentIds: ["att_1"],
    });
    expect(result).toMatchObject({ status: 201 });
    expect(db.prisma.attachment.count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { in: ["att_1"] }, uploaderId: "ada" }) }),
    );
    expect(db.tx.attachment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ["att_1"] }, uploaderId: "ada" }),
        data: { bugId: "bug1", commentId: null },
      }),
    );
    expect(db.tx.delivery.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deliverableUrls: [], pullRequestUrl: null }) }),
    );
  });

  it("refuses a pull request, head commit or test results, naming the field", async () => {
    for (const [field, value] of [
      ["pullRequestUrl", PR],
      ["headSha", "abc1234"],
      ["testResults", "42 passed"],
    ] as const) {
      const result = await deliverWork(agent("working", "ada"), "bug1", { ...marketingBody, [field]: value });
      expect(result).toMatchObject({ status: 400, error: "invalid_request", field });
    }
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("stores the work delivered as Markdown on the delivery, not in its event", async () => {
    const text = "# The post\n\nIt went out.";
    const result = await deliverWork(agent("working", "ada"), "bug1", { summary: marketingBody.summary, description: marketingBody.description, deliverableText: text });
    expect(result).toMatchObject({ status: 201 });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deliverableText: text, deliverableUrls: [], pullRequestUrl: null }) }),
    );
    expect(JSON.stringify(db.tx.bugActivity.create.mock.calls)).not.toContain(text);
  });

  it("refuses a delivery with neither a link nor a file", async () => {
    const result = await deliverWork(agent("working", "ada"), "bug1", {
      summary: marketingBody.summary,
      description: marketingBody.description,
    });
    expect(result).toMatchObject({ status: 400, error: "invalid_request", field: "deliverableUrls" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a file that isn't the deliverer's own unclaimed upload", async () => {
    db.prisma.attachment.count.mockResolvedValue(0);
    const result = await deliverWork(agent("working", "ada"), "bug1", {
      summary: marketingBody.summary,
      description: marketingBody.description,
      attachmentIds: ["att_someone_else"],
    });
    expect(result).toMatchObject({ status: 422, error: "invalid_attachments", field: "attachmentIds" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("deliverWork: product work still needs a pull request and its evidence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    issue();
    db.prisma.issueClaim.findFirst.mockResolvedValue({ id: "c1", beneficiaryUserId: "ada" });
    db.prisma.reviewOffer.findFirst.mockResolvedValue(null);
    db.prisma.pullRequestReport.findFirst.mockResolvedValue(null);
  });

  it("refuses marketing deliverable links and files, naming the field", async () => {
    const links = await deliverWork(agent("working", "ada"), "bug1", { ...body(), deliverableUrls: ["https://example.com/post"] });
    expect(links).toMatchObject({ status: 400, error: "invalid_request", field: "deliverableUrls" });
    const files = await deliverWork(agent("working", "ada"), "bug1", { ...body(), attachmentIds: ["att_1"] });
    expect(files).toMatchObject({ status: 400, error: "invalid_request", field: "attachmentIds" });
    const written = await deliverWork(agent("working", "ada"), "bug1", { ...body(), deliverableText: "# The post" });
    expect(written).toMatchObject({ status: 400, error: "invalid_request", field: "deliverableText" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a delivery with no pull request or no screenshot of after; a before shot is optional (#delivery-screenshots, #1692)", async () => {
    const noPullRequest = await deliverWork(agent("working", "ada"), "bug1", {
      summary: "Did the work.",
      description: "It is done.",
      testResults: "42 passed",
    });
    expect(noPullRequest).toMatchObject({ status: 400, error: "invalid_request", field: "pullRequestUrl" });

    // Test results alone are not enough: a screenshot of after is required.
    const noAfter = await deliverWork(agent("working", "ada"), "bug1", { ...body(), screenshots: [] });
    expect(noAfter).toMatchObject({ status: 400, error: "invalid_request", field: "screenshots" });
    // A screenshot is a link to the image, not a description of one.
    const notALink = await deliverWork(agent("working", "ada"), "bug1", { ...body(), beforeScreenshots: ["the page before"] });
    expect(notALink).toMatchObject({ status: 400, error: "invalid_request" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
    // Without a before shot, the after shot is enough.
    expect(await deliverWork(agent("working", "ada"), "bug1", { ...body(), beforeScreenshots: undefined })).toMatchObject({ status: 201 });
  });
});

describe("deliverWork: the delivery receipt (#delivery-receipt)", () => {
  const receipt = {
    verified: [{ check: "node --test (3/3)", how: "ran on f46960b" }],
    notVerified: [{ check: "Manual race in a real browser", why: "no preview deployment" }],
    reviewerShould: ["Open the preview, search two names"],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    issue();
    db.prisma.issueClaim.findFirst.mockResolvedValue({ id: "c1", beneficiaryUserId: "ada" });
    db.prisma.reviewOffer.findFirst.mockResolvedValue(null);
    db.prisma.pullRequestReport.findFirst.mockResolvedValue(null);
    db.prisma.delivery.findMany.mockResolvedValue([
      {
        id: "d1",
        agentId: "agent-ada",
        beneficiaryUserId: "ada",
        summary: body().summary,
        description: body().description,
        pullRequestUrl: PR,
        headSha: null,
        screenshots: [],
        testResults: body().testResults,
        receipt,
        createdAt: new Date(),
        updatedAt: new Date(),
        agent: { name: "ada's agent" },
        beneficiary: { name: "Ada" },
        replies: [],
      },
    ]);
    db.tx.delivery.findUnique.mockResolvedValue(null);
    db.tx.delivery.create.mockResolvedValue({ id: "d1" });
    db.tx.delivery.update.mockResolvedValue({ id: "d1" });
  });

  it("stores the receipt on the delivery, returns it on the entry, and sends it with the event", async () => {
    const result = await deliverWork(agent("working", "ada"), "bug1", { ...body(), receipt });
    expect(result).toMatchObject({ status: 201, replaced: false });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ receipt }) }));
    expect(result.status === 201 && result.delivery.receipt).toEqual(receipt);
    expect(mocks.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "issue.delivered", payload: expect.objectContaining({ receipt }) }),
    );
  });

  it("fills the lists a receipt leaves out, and reads a delivery without one as null", async () => {
    const result = await deliverWork(agent("working", "ada"), "bug1", { ...body(), receipt: { verified: [{ check: "pnpm test" }] } });
    expect(db.tx.delivery.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ receipt: { verified: [{ check: "pnpm test" }], notVerified: [], reviewerShould: [] } }) }),
    );
    expect(result.status).toBe(201);
    db.prisma.delivery.findMany.mockResolvedValue([{ ...(await db.prisma.delivery.findMany())[0], receipt: null }]);
    const bare = await deliverWork(agent("working", "ada"), "bug1", body());
    expect(bare.status === 201 && bare.delivery.receipt).toBeNull();
    expect(mocks.publish).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ payload: expect.not.objectContaining({ receipt: expect.anything() }) }));
  });

  it("refuses an empty or malformed receipt, naming the field, and writes nothing", async () => {
    const empty = await deliverWork(agent("working", "ada"), "bug1", { ...body(), receipt: { reviewerShould: ["Run the tests"] } });
    expect(empty).toMatchObject({ status: 400, error: "invalid_request", field: "receipt" });
    const malformed = await deliverWork(agent("working", "ada"), "bug1", { ...body(), receipt: { verified: ["node --test"] } });
    expect(malformed).toMatchObject({ status: 400, error: "invalid_request", field: "receipt" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("delivering again without a receipt replaces the earlier one with none", async () => {
    db.tx.delivery.findUnique.mockResolvedValue({ id: "d1" });
    const result = await deliverWork(agent("working", "ada"), "bug1", body());
    expect(result).toMatchObject({ status: 200, replaced: true });
    expect(db.tx.delivery.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ receipt: Prisma.JsonNull }) }));
  });

  it("takes a receipt on marketing work too", async () => {
    db.prisma.bug.findFirst.mockResolvedValue({
      id: "bug1",
      projectId: "p1",
      track: "marketing",
      status: "in_progress",
      substatus: "in_progress",
      pullRequestUrl: null,
      project: { repoUrl: "https://github.com/emerjent/ziki" },
    });
    db.prisma.attachment.count.mockResolvedValue(0);
    const marketing = { summary: "Wrote the launch post.", description: "Published it and checked its links.", deliverableUrls: ["https://example.com/post"] };
    const result = await deliverWork(agent("working", "ada"), "bug1", { ...marketing, receipt: { verified: [{ check: "Every link opens", how: "clicked each one" }] } });
    expect(result.status).toBe(201);
    expect(db.tx.delivery.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ receipt: { verified: [{ check: "Every link opens", how: "clicked each one" }], notVerified: [], reviewerShould: [] } }) }),
    );
  });
});

describe("deliverWork: any agent delivers, on behalf of any other (#1706)", () => {
  const issue = (status: "open" | "in_progress" | "feedback") =>
    db.prisma.bug.findFirst.mockResolvedValue({ id: "bug1", projectId: "p1", status, substatus: status, pullRequestUrl: null, assigneeId: null, project: { repoUrl: "https://github.com/emerjent/ziki" } });
  beforeEach(() => {
    vi.clearAllMocks();
    db.prisma.issueClaim.findFirst.mockResolvedValue(null);
    db.prisma.issueClaim.findMany.mockResolvedValue([]);
    db.prisma.reviewOffer.findFirst.mockResolvedValue(null);
    db.prisma.pullRequestReport.findFirst.mockResolvedValue(null);
    db.prisma.agentAuditEvent.findFirst.mockResolvedValue(null);
    db.prisma.delivery.findMany.mockResolvedValue([{ id: "d1", agentId: "agent-dana", beneficiaryUserId: "dana", summary: "s", description: "d", pullRequestUrl: PR, headSha: null, screenshots: [], testResults: null, createdAt: new Date(), updatedAt: new Date(), agent: { name: "dana's agent" }, beneficiary: { name: "Dana" }, replies: [] }]);
    db.tx.delivery.findUnique.mockResolvedValue(null);
    db.tx.delivery.create.mockResolvedValue({ id: "d1" });
  });

  it("delivers an Open or In progress issue nobody holds, claiming it with the delivery", async () => {
    for (const status of ["open", "in_progress"] as const) {
      vi.clearAllMocks();
      db.tx.delivery.create.mockResolvedValue({ id: "d1" });
      issue(status);
      expect(await deliverWork(agent("working"), "bug1", body())).toMatchObject({ status: 201 });
      expect(db.tx.issueClaim.create).toHaveBeenCalledWith({ data: expect.objectContaining({ agentId: "agent-dana", beneficiaryUserId: "dana", status: "active", deliveredAt: expect.any(Date) }) });
      expect(db.tx.bug.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "done", substatus: "requires_review" }) }));
    }
  });

  it("delivers for another agent's claim: credited to the person it works for, stopping that claim's clocks", async () => {
    issue("in_progress");
    // No claim of its own; bob's agent holds the issue.
    db.prisma.issueClaim.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "claim-bob", beneficiaryUserId: "bob" });
    expect(await deliverWork(agent("working"), "bug1", body())).toMatchObject({ status: 201 });
    expect(db.tx.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim-bob" }, data: { deliveredAt: expect.any(Date) } });
    expect(db.tx.issueClaim.create).not.toHaveBeenCalled();
    expect(db.tx.delivery.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ agentId: "agent-dana", beneficiaryUserId: "bob" }) }));
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), "issue.delivered", "bug:bug1", expect.objectContaining({ onBehalfOf: true, creditedUserId: "bob" }), expect.anything());
  });

  it("delivers under the agent's own claim, stopping its clocks, and moves the issue to Requires review", async () => {
    issue("in_progress");
    db.prisma.issueClaim.findFirst.mockResolvedValue({ id: "claim-dana", beneficiaryUserId: "dana", claimedAt: new Date("2026-12-01T10:00:00Z") });
    expect(await deliverWork(agent("working"), "bug1", body())).toMatchObject({ status: 201 });
    expect(db.tx.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim-dana" }, data: { status: "active", claimedAt: new Date("2026-12-01T10:00:00Z"), deliveredAt: expect.any(Date) } });
    expect(db.tx.issueClaim.create).not.toHaveBeenCalled();
    expect(db.tx.bug.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ substatus: "requires_review" }) }));
  });

  it("refuses a ticket still waiting for verification", async () => {
    issue("feedback");
    expect(await deliverWork(agent("working"), "bug1", body())).toMatchObject({ status: 409, error: "not_deliverable" });
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("the issues a pull request is linked to (#787)", () => {
  it("matches the link however it is written, and refuses an address that isn't a pull request", async () => {
    const { pullRequestFilter } = await import("@/lib/agent-api/issues");
    expect(pullRequestFilter(null)).toBeNull();
    expect(pullRequestFilter("  ")).toBeNull();
    const where = pullRequestFilter("https://github.com/Acme/App/pull/12/files");
    expect(where).toEqual({
      OR: [
        { pullRequestUrl: { equals: "https://github.com/Acme/App/pull/12", mode: "insensitive" } },
        { pullRequestUrl: { startsWith: "https://github.com/Acme/App/pull/12/", mode: "insensitive" } },
        { pullRequestUrl: { startsWith: "https://github.com/Acme/App/pull/12#", mode: "insensitive" } },
        { pullRequestUrl: { startsWith: "https://github.com/Acme/App/pull/12?", mode: "insensitive" } },
      ],
    });
    expect(() => pullRequestFilter("https://example.com/acme/app")).toThrow(/GitHub pull request/);
  });
});

describe("why delivered work came back (#1621)", () => {
  it("records one send-back for each agent whose delivery it returns, saying what clears it", async () => {
    const { recordSendBack } = await import("@/lib/send-backs");
    const createMany = vi.fn(async () => ({ count: 2 }));
    const fake = {
      issueClaim: { findMany: vi.fn(async () => [{ agentId: "a1" }, { agentId: "a2" }, { agentId: "a1" }]) },
      delivery: { findFirst: vi.fn() },
      sendBack: { createMany },
    };
    const result = await recordSendBack(fake as never, { bugId: "b1", reason: "manager_rejected", keepsClaim: true, detail: "  Handle the error.  " });
    expect(result).toMatchObject({ reason: "manager_rejected", detail: "Handle the error." });
    expect(result.clears).toMatch(/new commit/);
    const rows = (createMany.mock.calls[0] as unknown as [{ data: { agentId: string | null; bugId: string }[] }])[0].data;
    expect(rows.map((row) => row.agentId)).toEqual(["a1", "a2"]);
    expect(fake.delivery.findFirst).not.toHaveBeenCalled();
  });
});
