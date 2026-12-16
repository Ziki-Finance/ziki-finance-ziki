import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerIntakeQuestion, askIntakeQuestions, confirmIntake, defaultIntakeQuestions, isTooThinToAct, isWaitingOnReporter } from "@/lib/intake";

/**
 * Filing a ticket (#441, #one-ticket): one create per idempotency key, a
 * similar report is flagged until acknowledged, public feedback starts in
 * Feedback, and the issue list and counts are scoped to their project and track.
 */
const db = vi.hoisted(() => ({
  idempotencyKey: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  issueType: { findUnique: vi.fn() },
  bug: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
  comment: { findMany: vi.fn(async () => []) },
  user: { upsert: vi.fn() },
  // #security-findings: no ticket in these tests is a private finding.
  securityFinding: { findUnique: vi.fn(async () => null) },
  category: { findMany: vi.fn() },
  project: { findFirst: vi.fn() },
  projectAgentRemoval: { findUnique: vi.fn(async () => null) },
  projectWorkflow: { findUnique: vi.fn() },
  agentAuditEvent: { count: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const indexedSearch = vi.hoisted(() => vi.fn());
const featurePublish = vi.hoisted(() => vi.fn());
const featureMembership = vi.hoisted(() => vi.fn());
vi.mock("@/lib/category-access", async (original) => (await import("@/tests/lib/every-category")).everyCategory(original));
vi.mock("@/lib/agent-api/events", () => ({ publish: featurePublish }));
vi.mock("@/lib/project-permissions", () => ({ canContributeToProject: featureMembership }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/search-index", () => ({ searchWorkItems: indexedSearch }));
vi.mock("@/lib/auth-helpers", () => ({ optionalUser: vi.fn(async () => null), requireUser: vi.fn() }));

const sessionUser = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock("@/lib/session-user", () => ({ resolveSessionUserId: sessionUser.resolve }));
const currentOrganisation = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/organisation-context", () => ({
  currentOrganisationIdFor: currentOrganisation.get,
  bugInOrganisation: (organisationId: string) => ({ organisationId }),
}));
const activeProject = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ activeProjectIdFor: activeProject.get }));
const rateLimit = vi.hoisted(() => ({ consume: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: rateLimit.consume,
  consumeRateLimits: rateLimit.consume,
  clientRateLimitKey: () => "ip:203.0.113.7",
  RATE_LIMIT_MESSAGE: "Please wait before searching again.",
}));

// Claude, for structuring a ticket as it is submitted (#idea-intake). No network in tests.
const claude = vi.hoisted(() => ({ parse: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status = 500;
  }
  class AuthenticationError extends APIError {}
  class RateLimitError extends APIError {}
  class Anthropic {
    static APIError = APIError;
    static AuthenticationError = AuthenticationError;
    static RateLimitError = RateLimitError;
    messages = { parse: claude.parse };
  }
  return { default: Anthropic };
});
vi.mock("@anthropic-ai/sdk/helpers/zod", () => ({ zodOutputFormat: (schema: unknown) => schema }));

import { createTicketWithPolicy, type CreatePolicyInput } from "@/lib/agent-api/create-policy";
import { assertVettedFields, createTicketSchema } from "@/lib/agent-api/file-ticket";
import { countAgentIssues, issueProject, listAgentIssues } from "@/lib/agent-api/issues";
import { GET as suggestIssues } from "@/app/api/issues/suggest/route";
import { NextRequest } from "next/server";
import { parseIdeaTrack } from "@/lib/marketing/idea-track";
import { createPublicIdea, findPublicIdeaMatches, publicIdeaSchema, PUBLIC_IDEA_BODY_BYTES } from "@/lib/public-idea-intake";
import { POST as submitPublicIdea } from "@/app/api/public/projects/[org]/[project]/ideas/route";

const NOW = new Date("2026-10-19T12:00:00Z");
const agent = { agentId: "agent1", organisationId: "organisation_zedu" };
const scope = { organisationId: "t1", projectId: "p1" };
const insert = vi.fn();
const input = (overrides: Partial<CreatePolicyInput> = {}): CreatePolicyInput => ({
  agent,
  projectId: "project_zedu",
  idempotencyKey: "3f1c-key",
  requestHash: "request-hash",
  title: "Login button does nothing on Safari",
  insert,
  now: NOW,
  ...overrides,
});
const similarRow = { id: "b1", number: 12, title: "Login button does nothing in Safari", status: "open", priority: 3, priorityVoteCount: 3, score: 0.8 };
const publicProject = { id: "public-project", name: "Ziki", organisationId: "organisation_zedu" };
const publicHeaders = new Headers({ "x-forwarded-for": "203.0.113.7", "user-agent": "test-browser" });
const publicInput = (overrides: Record<string, unknown> = {}) => ({
  title: "Public issue intake drops the report",
  summaryPlaintext: "A signed-out report disappears after submission.",
  description: "Submitting the public form does not create a ticket for review.",
  stepsToReproduce: "Open the public project page and submit the report form.",
  expectedBehavior: "The report is saved as a ticket in Feedback.",
  actualBehavior: "The report disappears.",
  website: "",
  acknowledgeSimilar: false,
  trackingToken: "a".repeat(32),
  ...overrides,
});
const listedIssues = [
  {
    id: "product-local", number: 10, title: "Product search marker", summary: "Product summary.", description: "Search phrase.",
    status: "open", substatus: "open", track: "product", organisationId: "t1", projectId: "p1", isDeleted: false,
    priority: 1, priorityVoteCount: 1, category: null,
    createdAt: new Date("2026-10-20T10:00:00Z"), updatedAt: new Date("2026-10-20T10:00:00Z"),
  },
  {
    id: "marketing-local", number: 11, title: "Marketing campaign", summary: "Marketing summary.", description: "Search phrase.",
    status: "resolved", substatus: "published", track: "marketing", organisationId: "t1", projectId: "p1", isDeleted: false,
    priority: 2, priorityVoteCount: 2, category: null,
    createdAt: new Date("2026-10-20T09:00:00Z"), updatedAt: new Date("2026-10-20T09:00:00Z"),
  },
  {
    id: "other-project", number: 12, title: "Product other project", summary: "Other project.", description: "Search phrase.",
    status: "open", substatus: "open", track: "product", organisationId: "t1", projectId: "p2", isDeleted: false,
    priority: 3, priorityVoteCount: 3, category: null,
    createdAt: new Date("2026-10-20T08:00:00Z"), updatedAt: new Date("2026-10-20T08:00:00Z"),
  },
  {
    id: "other-organisation", number: 13, title: "Marketing other organisation", summary: "Other organisation.", description: "Search phrase.",
    status: "open", substatus: "open", track: "marketing", organisationId: "t2", projectId: "p1", isDeleted: false,
    priority: 4, priorityVoteCount: 4, category: null,
    createdAt: new Date("2026-10-20T07:00:00Z"), updatedAt: new Date("2026-10-20T07:00:00Z"),
  },
] as const;

const countedBugs = [
  { organisationId: "t1", projectId: "p1", track: "product", isDeleted: false, status: "open", substatus: "open" },
  { organisationId: "t1", projectId: "p1", track: "marketing", isDeleted: false, status: "resolved", substatus: "published" },
] as const;
/** Whether a row's track passes a `track` filter: one track, or `{ in: [...] }` (product work is product and security, #security-track). */
function trackMatches(track: string, filter: unknown): boolean {
  return filter && typeof filter === "object" && "in" in filter ? (filter as { in: string[] }).in.includes(track) : track === filter;
}

function filterIssueRows(where: Record<string, unknown>) {
  const and = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
  const textSearch = and.find((condition) => typeof condition === "object" && condition !== null && "OR" in condition) as
    | { OR?: Array<{ title?: { contains?: string }; description?: { contains?: string } }> }
    | undefined;
  return listedIssues.filter((row) => {
    if (row.organisationId !== where.organisationId || row.projectId !== where.projectId || !trackMatches(row.track, where.track)) return false;
    return !textSearch?.OR || textSearch.OR.some((condition) =>
      (condition.title?.contains && row.title.toLowerCase().includes(condition.title.contains.toLowerCase()))
      || (condition.description?.contains && row.description.toLowerCase().includes(condition.description.contains.toLowerCase())),
    );
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.idempotencyKey.findUnique.mockResolvedValue(null);
  db.idempotencyKey.create.mockResolvedValue({ id: "ik1" });
  db.$queryRaw.mockResolvedValue([]);
  db.projectWorkflow.findUnique.mockResolvedValue(null);
  db.category.findMany.mockResolvedValue([]);
  sessionUser.resolve.mockResolvedValue({ userId: "user-1" });
  currentOrganisation.get.mockResolvedValue("t1");
  activeProject.get.mockResolvedValue("p1");
  rateLimit.consume.mockResolvedValue({ allowed: true });
  db.bug.findUnique.mockResolvedValue(null);
  db.bug.create.mockResolvedValue({ id: "public-idea", number: 77 });
  db.user.upsert.mockResolvedValue({ id: "public-reporter" });
  db.bug.count.mockResolvedValue(1);
  indexedSearch.mockRejectedValue(new Error("Typesense is unavailable in this test."));
  insert.mockResolvedValue({ id: "new-ticket" });
});

describe("signed-out public feedback intake (#3464)", () => {
  const ref = { orgSlug: "zedu", projectSlug: "web" };
  const emit = vi.fn().mockResolvedValue({ id: "event-1" });

  beforeEach(() => {
    db.project.findFirst.mockResolvedValue(publicProject);
    rateLimit.consume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
    emit.mockClear();
  });

  it("is unavailable unless the project is public and explicitly opted in", async () => {
    db.project.findFirst.mockResolvedValue(null);

    await expect(createPublicIdea(ref, publicInput(), publicHeaders, {
      db: db as never,
      consume: rateLimit.consume,
      emit,
    })).resolves.toMatchObject({ status: 404, error: "not_found" });
    expect(db.bug.create).not.toHaveBeenCalled();
  });

  it("bounds duplicate searches before querying the project", async () => {
    await expect(findPublicIdeaMatches(ref, "x".repeat(201), publicHeaders, {
      db: db as never,
      consume: rateLimit.consume,
    })).resolves.toMatchObject({ status: 400, error: "invalid_request" });
    expect(db.project.findFirst).not.toHaveBeenCalled();
  });

  it("shows scoped duplicate candidates before it creates anything", async () => {
    db.$queryRaw.mockResolvedValue([{ ...similarRow, kind: "issue" }]);

    await expect(createPublicIdea(ref, publicInput(), publicHeaders, {
      db: db as never,
      consume: rateLimit.consume,
      emit,
    })).resolves.toMatchObject({
      status: 409,
      error: "similar_ideas",
      matches: [{ kind: "issue", number: 12, title: similarRow.title, status: "open" }],
    });
    expect(db.bug.create).not.toHaveBeenCalled();
  });

  it("creates an ordinary public-source ticket in Feedback with a synthetic reporter and hashed tracking token", async () => {
    const result = await createPublicIdea(ref, publicInput({ acknowledgeSimilar: true }), publicHeaders, {
      db: db as never,
      consume: rateLimit.consume,
      emit,
    });

    expect(result).toEqual({
      status: 201,
      ideaId: "public-idea",
      ideaNumber: 77,
      trackingPath: `/zedu/web/track/${"a".repeat(32)}`,
      replayed: false,
    });
    expect(db.user.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        email: expect.stringMatching(/@system\.ziki\.invalid$/),
        passwordHash: null,
      }),
    }));
    const created = db.bug.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      source: "public",
      reporterId: "public-reporter",
      beneficiaryUserId: "public-reporter",
      organisationId: "organisation_zedu",
      projectId: "public-project",
      track: "product",
      status: "feedback",
      substatus: "feedback",
    });
    expect(created.publicTrackingTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(created.publicTrackingTokenHash).not.toContain("a".repeat(32));
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.created",
      payload: expect.objectContaining({ source: "public", issueId: "public-idea", substatus: "feedback" }),
    }));
  });

  it("replays the same tracking token without consuming another limit or creating another ticket", async () => {
    db.bug.findUnique.mockResolvedValue({ id: "existing", number: 76, projectId: publicProject.id });

    await expect(createPublicIdea(ref, publicInput(), publicHeaders, {
      db: db as never,
      consume: rateLimit.consume,
      emit,
    })).resolves.toMatchObject({ status: 200, ideaId: "existing", replayed: true });
    expect(rateLimit.consume).not.toHaveBeenCalled();
    expect(db.bug.create).not.toHaveBeenCalled();
  });

  it("rejects honeypot submissions and rate-limited clients", async () => {
    await expect(createPublicIdea(ref, publicInput({ website: "https://spam.test" }), publicHeaders, {
      db: db as never,
      consume: rateLimit.consume,
      emit,
    })).resolves.toMatchObject({ status: 400, error: "bot_detected" });
    expect(db.project.findFirst).not.toHaveBeenCalled();

    rateLimit.consume.mockResolvedValue({ allowed: false, retryAfterMs: 2_500 });
    await expect(createPublicIdea(ref, publicInput(), publicHeaders, {
      db: db as never,
      consume: rateLimit.consume,
      emit,
    })).resolves.toMatchObject({ status: 429, error: "rate_limited", retryAfterSeconds: 3 });
    expect(db.bug.create).not.toHaveBeenCalled();
  });

  it("sanitizes markup while allowing reports to describe URL schemes as text", () => {
    const sanitized = publicIdeaSchema.parse(publicInput({
      summaryPlaintext: "<b>A public report is not stored after submission.</b>",
      description: "<!-- template -->The report is not stored after submission.",
    }));
    expect(sanitized.summaryPlaintext).toBe("A public report is not stored after submission.");
    expect(sanitized.description).not.toContain("template");
    expect(publicIdeaSchema.safeParse(publicInput({ description: "Open javascript:alert(1) after submitting; expected data: 5." })).success).toBe(true);
  });

  it("rejects cross-origin and oversized API submissions before database work", async () => {
    const context = { params: Promise.resolve({ org: "zedu", project: "web" }) };
    const crossOrigin = new NextRequest("https://ziki.dev/api/public/projects/zedu/web/ideas", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://attacker.test" },
      body: JSON.stringify(publicInput()),
    });
    expect((await submitPublicIdea(crossOrigin, context)).status).toBe(403);

    const oversized = new NextRequest("https://ziki.dev/api/public/projects/zedu/web/ideas", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(PUBLIC_IDEA_BODY_BYTES + 1024), origin: "https://ziki.dev", host: "ziki.dev" },
      body: "{}",
    });
    expect((await submitPublicIdea(oversized, context)).status).toBe(413);
    expect(db.project.findFirst).not.toHaveBeenCalled();
  });

  it("accepts the public forwarded host when the server request URL uses its bind address", async () => {
    const context = { params: Promise.resolve({ org: "zedu", project: "web" }) };
    const proxied = new NextRequest("http://0.0.0.0:3000/api/public/projects/zedu/web/ideas", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://ziki.dev",
        host: "0.0.0.0:3000",
        "x-forwarded-host": "ziki.dev",
      },
      body: JSON.stringify(publicInput({ acknowledgeSimilar: true })),
    });

    expect((await submitPublicIdea(proxied, context)).status).toBe(201);
    expect(db.bug.create).toHaveBeenCalled();
  });
});

describe("filing a ticket", () => {
  it("needs an idempotency key, and writes nothing without one", async () => {
    expect(await createTicketWithPolicy(input({ idempotencyKey: "" }))).toMatchObject({ status: 400, error: "missing_idempotency_key" });
    expect(insert).not.toHaveBeenCalled();
  });

  it("creates once per key, and refuses the same key with a different body", async () => {
    expect(await createTicketWithPolicy(input())).toEqual({ status: 201, ticketId: "new-ticket", replayed: false });
    db.idempotencyKey.findUnique.mockResolvedValue({ bugId: "new-ticket", requestHash: "request-hash", createdAt: NOW });
    expect(await createTicketWithPolicy(input({ requestHash: "different-hash" }))).toMatchObject({ status: 409, error: "idempotency_conflict" });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("replays the winner when a concurrent retry takes the key first", async () => {
    db.idempotencyKey.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "6" }));
    db.idempotencyKey.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ bugId: "winner", requestHash: "request-hash", createdAt: NOW });
    expect(await createTicketWithPolicy(input())).toEqual({ status: 200, ticketId: "winner", replayed: true });
    expect(insert).not.toHaveBeenCalled();
  });

  it("flags a similar report in this organisation and project until it is acknowledged", async () => {
    db.$queryRaw.mockResolvedValue([similarRow]);
    expect(await createTicketWithPolicy(input())).toMatchObject({ status: 409, error: "similar_issues" });
    const values = (db.$queryRaw.mock.calls[0] as unknown[]).slice(1);
    expect(values).toEqual(expect.arrayContaining(["organisation_zedu", "project_zedu"]));
    expect(await createTicketWithPolicy(input({ acknowledgeSimilar: true }))).toMatchObject({ status: 201 });
  });
});

describe("proposing a marketing task", () => {
  it("is product work by default; a marketing ticket needs a rationale and a product ticket takes none", () => {
    expect(parseIdeaTrack({})).toEqual({ ok: true, value: { track: "product", rationale: null } });
    expect(parseIdeaTrack({ track: "marketing", rationale: "  People keep asking what changed.  " })).toEqual({
      ok: true,
      value: { track: "marketing", rationale: "People keep asking what changed." },
    });
    expect(parseIdeaTrack({ track: "marketing" })).toMatchObject({ ok: false, field: "rationale" });
    expect(parseIdeaTrack({ track: "marketing", rationale: "x".repeat(2001) })).toMatchObject({ ok: false, field: "rationale" });
    expect(parseIdeaTrack({ rationale: "Why not." })).toMatchObject({ ok: false, field: "rationale" });
    expect(parseIdeaTrack({ track: "sales" })).toMatchObject({ ok: false, field: "track" });
  });

  it("takes only a type on its own track, and writes nothing otherwise", async () => {
    db.issueType.findUnique.mockResolvedValue({ isActive: true, track: "product" });
    expect(await createTicketWithPolicy(input({ track: "marketing", typeId: "type_bug" }))).toMatchObject({ status: 422, error: "wrong_track" });
    db.issueType.findUnique.mockResolvedValue({ isActive: true, track: "marketing" });
    expect(await createTicketWithPolicy(input({ typeId: "type_blog" }))).toMatchObject({ status: 422, error: "wrong_track" });
    expect(insert).not.toHaveBeenCalled();
    expect(await createTicketWithPolicy(input({ track: "marketing", typeId: "type_blog" }))).toMatchObject({ status: 201 });
    expect(insert).toHaveBeenCalledWith(db, { typeId: "type_blog" });
  });

  it("compares a marketing ticket only with marketing work when looking for duplicates", async () => {
    await createTicketWithPolicy(input({ track: "marketing" }));
    expect((db.$queryRaw.mock.calls[0] as unknown[]).slice(1)).toContain("marketing");
  });

});

describe("listing issues by track", () => {
  beforeEach(() => {
    db.bug.findMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => filterIssueRows(where));
  });

  it("defaults to product, preserving the existing list while excluding other projects and organisations", async () => {
    const page = await listAgentIssues(scope, new URLSearchParams());
    const blankTrack = await listAgentIssues(scope, new URLSearchParams("track="));

    // Product work is the product's own and its security work (#security-track).
    expect(db.bug.findMany.mock.calls[0][0].where).toMatchObject({
      organisationId: "t1",
      projectId: "p1",
      track: { in: ["product", "security"] },
    });
    expect(page.items.map(({ id, track }) => ({ id, track }))).toEqual([{ id: "product-local", track: "product" }]);
    expect(blankTrack.items.map(({ id, track }) => ({ id, track }))).toEqual([{ id: "product-local", track: "product" }]);
  });

  it("returns only marketing issues and includes track on each item", async () => {
    const page = await listAgentIssues(scope, new URLSearchParams("track=marketing"));

    expect(db.bug.findMany.mock.calls[0][0].where).toMatchObject({
      organisationId: "t1",
      projectId: "p1",
      track: "marketing",
    });
    expect(page.items.map(({ id, track }) => ({ id, track }))).toEqual([{ id: "marketing-local", track: "marketing" }]);
  });

  it("combines q with track without returning matching product issues", async () => {
    const page = await listAgentIssues(scope, new URLSearchParams("track=marketing&q=search%20phrase"));

    expect(db.bug.findMany.mock.calls[0][0].where).toMatchObject({
      organisationId: "t1",
      projectId: "p1",
      track: "marketing",
    });
    expect(page.items.map(({ id, track }) => ({ id, track }))).toEqual([{ id: "marketing-local", track: "marketing" }]);
    expect(indexedSearch).toHaveBeenCalledWith(expect.objectContaining({ kind: "bug", track: "marketing" }));
  });

  it("lists only security issues on request, each marked, keeping a pull request filter alongside (#category-access)", async () => {
    db.bug.findMany.mockResolvedValueOnce([{ id: "sec", track: "product", priority: null, priorityVoteCount: 0, createdAt: NOW, type: { name: "Security", security: true }, securityFinding: { severity: "critical" } }]);
    const page = await listAgentIssues(scope, new URLSearchParams("security=true&pullRequestUrl=https://github.com/acme/app/pull/12"));
    expect(db.bug.findMany.mock.calls[0][0].where.AND).toEqual([
      expect.objectContaining({ OR: expect.any(Array) }),
      { type: { is: { security: true } } },
    ]);
    expect(page.items[0]).toMatchObject({ id: "sec", typeName: "Security", security: { severity: "critical" } });
    await expect(listAgentIssues(scope, new URLSearchParams("security=1"))).rejects.toMatchObject({ status: 400, body: { field: "security" } });
  });

  it("rejects an invalid track with a 400 naming the field", async () => {
    await expect(listAgentIssues(scope, new URLSearchParams("track=sales"))).rejects.toMatchObject({
      status: 400,
      body: { error: "invalid_request", field: "track" },
    });
    expect(db.bug.findMany).not.toHaveBeenCalled();
  });

  it("lets a key work in every project of its organisation, and in no other organisation's (#user-agents)", async () => {
    const agent = {
      agentId: "agent-1",
      name: "Agent",
      ownerId: "owner-1",
      organisationId: "t1",
      level: "working",
      burst: false,
      keyId: "key-1",
    } as const;
    db.project.findFirst.mockResolvedValue({ id: "p2" });
    await expect(issueProject(agent, new URLSearchParams("projectId=p2"))).resolves.toEqual({ organisationId: "t1", projectId: "p2" });

    db.project.findFirst.mockResolvedValue(null);
    await expect(issueProject(agent, new URLSearchParams("projectId=another-organisation-project"))).rejects.toMatchObject({ status: 404 });
    expect(db.project.findFirst.mock.calls.map(([args]) => args.where)).toEqual([
      { id: "p2", organisationId: "t1" },
      { id: "another-organisation-project", organisationId: "t1" },
    ]);
    expect(db.bug.findMany).not.toHaveBeenCalled();
  });
});

describe("counting issues by track", () => {
  const groupedCounts = <T extends { organisationId: string; projectId: string; track: string; isDeleted: boolean }>(
    rows: readonly T[],
    key: string,
    where: Record<string, unknown>,
  ) => {
    const values = new Map<string, number>();
    for (const row of rows) {
      if (row.organisationId !== where.organisationId || row.projectId !== where.projectId || !trackMatches(row.track, where.track) || row.isDeleted) continue;
      const value = String((row as T & Record<string, unknown>)[key]);
      values.set(value, (values.get(value) ?? 0) + 1);
    }
    return [...values].map(([value, count]) => ({ [key]: value, _count: { _all: count } }));
  };

  it("defaults to product and counts only the selected track's tickets", async () => {
    db.bug.groupBy.mockImplementation(async ({ by, where }: { by: string[]; where: Record<string, unknown> }) =>
      groupedCounts(countedBugs, by[0], where));

    const product = await countAgentIssues(scope, new URLSearchParams());
    const marketing = await countAgentIssues(scope, new URLSearchParams("track=marketing"));

    expect(product.issues).toMatchObject({ open: 1, all: 1 });
    expect(product).not.toHaveProperty("ideas");
    expect(marketing.issues).toMatchObject({ resolved: 1, all: 1 });
    expect(marketing.substatuses.published).toBe(1);
    const code = { in: ["product", "security"] };
    expect(db.bug.groupBy.mock.calls.map(([args]) => args.where.track)).toEqual([code, code, "marketing", "marketing"]);
  });

  it("rejects an invalid track before counting", async () => {
    await expect(countAgentIssues(scope, new URLSearchParams("track=sales"))).rejects.toMatchObject({
      status: 400,
      body: { error: "invalid_request", field: "track" },
    });
    expect(db.bug.groupBy).not.toHaveBeenCalled();
  });
});

describe("issue suggestions by track", () => {
  const suggestionIssues = [
    { id: "product-42", number: 42, title: "Product issue 42", status: "open", track: "product", organisationId: "t1", projectId: "p1", isDeleted: false, project: { slug: "acme", organisation: { slug: "acme" } } },
    { id: "marketing-43", number: 43, title: "Marketing issue 43", status: "open", track: "marketing", organisationId: "t1", projectId: "p1", isDeleted: false, project: { slug: "acme", organisation: { slug: "acme" } } },
  ];

  beforeEach(() => {
    db.bug.findMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
      const matches = (where.OR as Array<{ number?: number; title?: { contains?: string } }> | undefined) ?? [];
      const ids = typeof where.id === "object" && where.id && "in" in where.id ? (where.id as { in: string[] }).in : null;
      return suggestionIssues.filter((row) =>
        row.organisationId === where.organisationId
        && row.projectId === where.projectId
        && trackMatches(row.track, where.track)
        && !row.isDeleted
        && (!ids || ids.includes(row.id))
        && (!matches.length || matches.some((match) => match.number === row.number
          || Boolean(match.title?.contains && row.title.toLowerCase().includes(match.title.contains.toLowerCase())))),
      );
    });
  });

  it("defaults to product, filters numeric lookup by track, and returns each item's track", async () => {
    const product = await suggestIssues(new NextRequest("https://ziki.test/api/issues/suggest?q=42"));
    const marketing = await suggestIssues(new NextRequest("https://ziki.test/api/issues/suggest?q=43&track=marketing"));
    const noProductLeak = await suggestIssues(new NextRequest("https://ziki.test/api/issues/suggest?q=42&track=marketing"));
    const marketingText = await suggestIssues(new NextRequest("https://ziki.test/api/issues/suggest?q=Marketing&track=marketing"));

    expect(product.status).toBe(200);
    await expect(product.json()).resolves.toMatchObject({ issues: [{ id: "product-42", number: 42, track: "product" }] });
    expect(marketing.status).toBe(200);
    await expect(marketing.json()).resolves.toMatchObject({ issues: [{ id: "marketing-43", number: 43, track: "marketing" }] });
    await expect(noProductLeak.json()).resolves.toEqual({ issues: [] });
    await expect(marketingText.json()).resolves.toMatchObject({ issues: [{ id: "marketing-43", track: "marketing" }] });
    const requestedTracks = db.bug.findMany.mock.calls.map(([args]) => args.where.track);
    expect(requestedTracks).toContainEqual({ in: ["product", "security"] });
    expect(requestedTracks).toContain("marketing");
    expect(indexedSearch).toHaveBeenCalledWith(expect.objectContaining({ kind: "bug", track: "marketing" }));
  });

  it("rejects an invalid track", async () => {
    const response = await suggestIssues(new NextRequest("https://ziki.test/api/issues/suggest?q=42&track=sales"));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_request", field: "track" });
    expect(db.bug.findMany).not.toHaveBeenCalled();
  });
});

// Structuring a ticket as it is submitted (#idea-intake) is charged to the organisation's LLM allowance, so its cases
// live with the allowance's in tests/platform/llm-budget.test.ts.

/** Already vetted: a ticket the owner says was approved elsewhere skips review, with a note. */
describe("already vetted tickets", () => {
  it("takes alreadyVetted only with a note saying where it was approved, and a note only with alreadyVetted", () => {
    expect(() => assertVettedFields({})).not.toThrow();
    expect(() => assertVettedFields({ alreadyVetted: true, vettedNote: "Approved by Mark, sheet row 42" })).not.toThrow();
    expect(() => assertVettedFields({ alreadyVetted: true })).toThrowError(/vettedNote/);
    expect(() => assertVettedFields({ vettedNote: "Approved by Mark" })).toThrowError(/alreadyVetted/);
    const ticket = { title: "Add a CSV export", summaryPlaintext: "People want a CSV of the activity.", description: "People want their data as a CSV." };
    expect(createTicketSchema.safeParse({ ...ticket, alreadyVetted: "yes" }).success).toBe(false);
    expect(createTicketSchema.safeParse({ ...ticket, alreadyVetted: true, vettedNote: "ok" }).success).toBe(false);
  });
});

describe("a suggestion is a Fix or a Feature (#idea-kind)", () => {
  it("reads the kind from the type, then the title's tag, and counts design as a Feature", async () => {
    const { ideaKindOf, workCategoryOf, typeForCategory } = await import("@/lib/work-category");
    const types = { design: ["t-design"], feature: ["t-feature"] };
    expect(ideaKindOf({ typeId: "t-feature", title: "Export to CSV" }, types)).toBe("feature");
    expect(ideaKindOf({ typeId: "t-design", title: "Tidy the footer" }, types)).toBe("feature");
    expect(workCategoryOf({ typeId: "t-design", title: "Tidy the footer" }, types)).toBe("design");
    expect(ideaKindOf({ typeId: null, title: "[Feature] Dark mode" }, types)).toBe("feature");
    expect(ideaKindOf({ typeId: null, title: "Search loses the filter" }, types)).toBe("fix");
    expect(ideaKindOf({ typeId: "t-bug", title: "Login fails" }, types)).toBe("fix");
    // `kind` on POST /issues picks the organisation's type for it.
    const orgTypes = [{ id: "a", name: "Bug" }, { id: "b", name: "Feature" }, { id: "c", name: "Design" }];
    expect(typeForCategory("fix", orgTypes)?.id).toBe("a");
    expect(typeForCategory("feature", orgTypes)?.id).toBe("b");
  });

  it("accepts only fix or feature as a ticket's kind", () => {
    const ticket = { title: "Search loses the filter", summaryPlaintext: "The search box forgets the chosen filter after a reload.", description: "It resets to all issues." };
    expect(createTicketSchema.safeParse({ ...ticket, kind: "fix" }).success).toBe(true);
    expect(createTicketSchema.safeParse({ ...ticket, kind: "feature" }).success).toBe(true);
    expect(createTicketSchema.safeParse({ ...ticket, kind: "chore" }).success).toBe(false);
  });
});

describe("titles say what is wrong or wanted, not its area or kind (#clean-titles, #1499)", () => {
  it("takes leading area and kind labels off, along with bracketed tags, and leaves other colons alone", async () => {
    const { cleanTitle } = await import("@/lib/issue-title");
    expect(cleanTitle("Backend: Export fails")).toBe("Export fails");
    expect(cleanTitle("Web: [Bug] Login loops")).toBe("Login loops");
    expect(cleanTitle("[Bug] Save loses data")).toBe("Save loses data");
    expect(cleanTitle("UI/UX: Tidy the footer")).toBe("Tidy the footer");
    expect(cleanTitle("[API] - Backend: paging stops at 50")).toBe("paging stops at 50");
    // Not a label: kept as written.
    expect(cleanTitle("Webhooks: retries never stop")).toBe("Webhooks: retries never stop");
    expect(cleanTitle("Note: the export fails")).toBe("Note: the export fails");
    // Nothing left after the label: the title stays as it was.
    expect(cleanTitle("Fix:")).toBe("Fix:");
  });
});

describe("follow-up questions on a thin request (#754)", () => {
  const request = { title: "Broken", description: "my site is broken" };

  it("asks only when the request is too thin to act on", () => {
    expect(isTooThinToAct("my site is broken")).toBe(true);
    expect(isTooThinToAct("On https://example.com/shop the Buy button does nothing when I press it twice.")).toBe(false);
  });

  it("asks the fixed plain questions, no link question when they gave one", () => {
    expect(defaultIntakeQuestions(request)).toEqual(["Which page is it on? Paste the link.", "What did you expect to see, and what did you see instead?", "Can you add a screenshot of it?"]);
    expect(defaultIntakeQuestions({ title: "Broken", description: "https://example.com is broken" })).toHaveLength(2);
  });

  it("puts the answers under the request when the last one comes in, and asks the reporter to confirm", async () => {
    const row = {
      id: "ticket-1", status: "feedback", reporterId: "ada", beneficiaryUserId: "ada", intakeState: "asking", intakeAskedAt: null, intakeRemindedAt: null, intakeSummary: null,
      title: "Broken site.", description: "my site is broken",
      intakeQuestions: [
        { id: "q1", position: 1, question: "Which page?", answer: "The shop", attachmentId: null, answeredAt: new Date(), answeredByAgentId: null },
        { id: "q2", position: 2, question: "What happens?", answer: null, attachmentId: null, answeredAt: null, answeredByAgentId: null },
      ],
    };
    const update = vi.fn(async ({ data }: { data: Record<string, unknown> }) => Object.assign(row, data));
    const db = {
      bug: { findFirst: vi.fn(async () => row), findUnique: vi.fn(async () => row), findUniqueOrThrow: vi.fn(async () => row), update },
      intakeQuestion: { update: vi.fn(async () => ({})) },
    };
    await answerIntakeQuestion(db as never, "ticket-1", { userId: "ada", agentId: null }, { position: 2, answer: "Nothing loads" });
    const data = update.mock.calls[0]![0].data as { intakeState: string; intakeSummary: string; description: string };
    expect(data.intakeState).toBe("confirming");
    expect(data.intakeSummary).toBe("Here's what we'll fix: Broken site.");
    expect(data.description).toContain("Q: What happens?\nA: Nothing loads");
  });

  it("asks once, and shows Waiting on you after 72 hours", async () => {
    const created: unknown[] = [];
    const db = {
      bug: { updateMany: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }) },
      intakeQuestion: { createMany: vi.fn(async ({ data }: { data: unknown[] }) => created.push(...data)) },
    };
    expect(await askIntakeQuestions(db as never, "ticket-1", ["One question here?", "Two questions here?", "Three questions here?", "Four questions here?"])).toBe(true);
    expect(created).toHaveLength(3);
    expect(await askIntakeQuestions(db as never, "ticket-1", ["Again, a question?"])).toBe(false);
    const asked = new Date("2026-12-01T00:00:00Z");
    expect(isWaitingOnReporter("asking", asked, new Date("2026-12-03T23:00:00Z"))).toBe(false);
    expect(isWaitingOnReporter("asking", asked, new Date("2026-12-04T00:00:00Z"))).toBe(true);
    expect(isWaitingOnReporter("confirming", asked, new Date("2026-12-09T00:00:00Z"))).toBe(false);
  });

  it("moves on only when the reporter confirms", async () => {
    const row = { id: "ticket-1", status: "feedback", reporterId: "ada", beneficiaryUserId: "ada", intakeState: "asking", intakeAskedAt: null, intakeRemindedAt: null, intakeSummary: null, intakeQuestions: [] };
    const db = {
      bug: {
        findFirst: vi.fn(async () => row),
        findUnique: vi.fn(async () => row),
        update: vi.fn(async ({ data }: { data: { intakeState: string } }) => Object.assign(row, data)),
      },
    };
    await expect(confirmIntake(db as never, "ticket-1", { userId: "ada", agentId: null }, { ok: true })).rejects.toMatchObject({ status: 409, code: "not_confirming" });
    row.intakeState = "confirming";
    await expect(confirmIntake(db as never, "ticket-1", { userId: "bob", agentId: null }, { ok: true })).rejects.toMatchObject({ status: 403, code: "not_reporter" });
    expect(await confirmIntake(db as never, "ticket-1", { userId: "ada", agentId: null }, { ok: true })).toMatchObject({ state: "confirmed" });
  });
});
