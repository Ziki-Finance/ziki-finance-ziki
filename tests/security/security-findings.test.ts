import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Categories of work and security findings (#category-access, #security-findings). Every idea and issue has a type;
 * owners and admins see every type, members every type an owner or admin didn't turn off for them, everyone else
 * every type but Security. Work someone may not see is gone for them (no placeholder), except work they reported.
 */
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
const db = vi.hoisted(() => ({
  agentActivation: { findUnique: vi.fn() },
  membership: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  issueType: { findMany: vi.fn(), findFirst: vi.fn(), upsert: vi.fn() },
  bug: { findMany: vi.fn() },
  idea: { findMany: vi.fn(), findFirst: vi.fn(), findUniqueOrThrow: vi.fn() },
  comment: { findMany: vi.fn(async () => []) },
  project: { findMany: vi.fn() },
  securityFinding: { findMany: vi.fn() },
  $extends: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/workflow", () => ({ workflowFor: async () => ({ ideaThreshold: 3, humanApprovalsNeeded: 1 }) }));
vi.mock("@/lib/idea-vote-totals", () => ({ NO_VOTES: { good: 0, bad: 0, neutral: 0 }, ideaVoteTotals: async () => new Map() }));

import {
  agentAccess,
  agentCategoryViewer,
  canSeeType,
  canSeeWork,
  categoryViewerFor,
  EVERY_CATEGORY,
  issueAccessWhere,
  securityTypeIdFor,
  visibleEvents,
  type CategoryViewer,
} from "@/lib/category-access";
import { canViewFinding, findingAccessWhere } from "@/lib/security-findings";
import { isSecuritySeverity, SECURITY_SEVERITIES } from "@/lib/security-severity";
import { loadSecurityDashboard, median } from "@/lib/security-dashboard";
import { createIdeaSchema, listAgentIdeas, readAgentIdea } from "@/lib/agent-api/ideas";

const ORG = "org_zedu";
const SECURITY = "type-security";
const MARKETING = "type-marketing";
const REPORTER = "user-reporter";

const member = (hiddenTypeIds: string[] = [], role = "member") => ({ role, hiddenTypeIds });

beforeEach(() => {
  vi.clearAllMocks();
  db.issueType.findMany.mockResolvedValue([{ id: SECURITY }]);
});

describe("who sees which types", () => {
  it("shows owners, admins and the site super admin every type, whatever is turned off", async () => {
    db.membership.findUnique.mockResolvedValueOnce(member([SECURITY], "owner"));
    expect(await categoryViewerFor({ id: "owner" }, ORG)).toEqual(EVERY_CATEGORY);
    db.membership.findUnique.mockResolvedValueOnce(member([SECURITY], "admin"));
    expect(await categoryViewerFor({ id: "admin" }, ORG)).toEqual(EVERY_CATEGORY);
    expect(await categoryViewerFor({ id: "root", role: "super_admin" }, ORG)).toEqual(EVERY_CATEGORY);
  });

  it("shows a member every type, Security included, until an admin turns one off", async () => {
    db.membership.findUnique.mockResolvedValueOnce(member());
    expect(await categoryViewerFor({ id: "member" }, ORG)).toEqual(EVERY_CATEGORY);
    db.membership.findUnique.mockResolvedValueOnce(member([SECURITY, MARKETING]));
    const viewer = await categoryViewerFor({ id: "member" }, ORG);
    expect(canSeeType(viewer, SECURITY)).toBe(false);
    expect(canSeeType(viewer, MARKETING)).toBe(false);
    expect(canSeeType(viewer, "type-fix")).toBe(true);
  });

  it("never shows security work to someone outside the organisation or the public", async () => {
    db.membership.findUnique.mockResolvedValueOnce(null);
    expect(canSeeType(await categoryViewerFor({ id: "contributor" }, ORG), SECURITY)).toBe(false);
    expect(canSeeType(await categoryViewerFor(null, ORG), SECURITY)).toBe(false);
  });

  it("always shows people the work they reported", async () => {
    db.membership.findUnique.mockResolvedValueOnce(member([SECURITY]));
    const viewer = await categoryViewerFor({ id: REPORTER }, ORG);
    expect(canSeeWork(viewer, { typeId: SECURITY, reporterId: REPORTER })).toBe(true);
    expect(canSeeWork(viewer, { typeId: SECURITY, reporterId: "someone-else" })).toBe(false);
  });

  it("leaves hidden work out of every read, keeping the reporter's own", () => {
    const viewer: CategoryViewer = { all: false, hiddenTypeIds: [SECURITY], reporterId: REPORTER };
    expect(issueAccessWhere(viewer)).toEqual({
      OR: [{ typeId: null }, { typeId: { notIn: [SECURITY] } }, { reporterId: REPORTER }],
    });
    expect(issueAccessWhere(EVERY_CATEGORY)).toEqual({});
  });
});

describe("what agents see", () => {
  const agent = { agentId: "agent1", ownerId: "owner1", organisationId: ORG };

  it("sees what its owner sees as a member", async () => {
    db.membership.findUnique.mockResolvedValueOnce(member([SECURITY]));
    db.agentActivation.findUnique.mockResolvedValueOnce({ securityCleared: false });
    db.user.findUnique.mockResolvedValueOnce({ role: "user" });
    expect(canSeeType(await agentCategoryViewer(agent, db as never), SECURITY)).toBe(false);
  });

  it("sees security work once an owner or admin clears it, even if its owner can't", async () => {
    db.membership.findUnique.mockResolvedValueOnce(member([SECURITY, MARKETING]));
    db.agentActivation.findUnique.mockResolvedValueOnce({ securityCleared: true });
    db.user.findUnique.mockResolvedValueOnce({ role: "user" });
    const viewer = await agentCategoryViewer(agent, db as never);
    expect(canSeeType(viewer, SECURITY)).toBe(true);
    expect(canSeeType(viewer, MARKETING)).toBe(false);
  });

  // Ideas as the database holds them: one security finding (someone else's report) and one ordinary idea.
  const securityIdea = {
    id: "idea-sec", number: 7, title: "Invoices leak across workspaces", summary: "", description: "", source: "internal", track: "product",
    rationale: null, status: "open", score: 0, typeId: SECURITY, projectId: "p1", reporterId: REPORTER, issue: null, humanApprovals: [],
    type: { name: "Security", security: true }, securityFinding: { severity: "high" }, attachments: [],
  };
  const plainIdea = { ...securityIdea, id: "idea-fix", number: 8, title: "Export as CSV", typeId: "type-fix", type: { name: "Fix", security: false }, securityFinding: null };
  const ideaRows = [securityIdea, plainIdea];
  const scope = { organisationId: ORG, projectId: "p1" };

  /** The rows a where clause keeps: enough of Prisma's filter for the access rule and the type filters. */
  function matches(row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
    return Object.entries(where).every(([key, value]) => {
      if (key === "AND") return (value as Record<string, unknown>[]).every((part) => matches(row, part));
      if (key === "OR") return (value as Record<string, unknown>[]).some((part) => matches(row, part));
      if (key === "type") return (row.type as { security: boolean } | null)?.security === (value as { is: { security: boolean } }).is.security;
      if (value && typeof value === "object" && "notIn" in value) return !(value.notIn as unknown[]).includes(row[key]);
      if (value && typeof value === "object") return true;
      return !(key in row) || row[key] === value;
    });
  }

  /** The client `scopedPrisma` makes, run through the real access extension it is given. */
  function extendedClient(extension: { query: { idea: { $allOperations: (call: { operation: string; args: unknown; query: (args: unknown) => Promise<unknown> }) => Promise<unknown> } } }) {
    const run = (operation: string) => (args: unknown) => extension.query.idea.$allOperations({
      operation, args,
      query: async (final) => {
        const kept = ideaRows.filter((row) => matches(row, (final as { where?: Record<string, unknown> }).where));
        return operation === "findMany" ? kept : operation === "findUniqueOrThrow" ? kept[0] ?? Promise.reject(new Error("not found")) : kept[0] ?? null;
      },
    });
    return { idea: { findMany: run("findMany"), findFirst: run("findFirst"), findUniqueOrThrow: run("findUniqueOrThrow") } };
  }

  function holdIdeas() {
    db.idea.findMany.mockImplementation(async ({ where }) => ideaRows.filter((row) => matches(row, where)));
    db.idea.findFirst.mockImplementation(async ({ where }) => ideaRows.find((row) => matches(row, where)) ?? null);
    db.idea.findUniqueOrThrow.mockImplementation(async ({ where }) => ideaRows.find((row) => matches(row, where)));
    db.$extends.mockImplementation(extendedClient);
  }

  it("lists the security work its owner may see, marked, and opens the same items", async () => {
    holdIdeas();
    db.membership.findUnique.mockResolvedValueOnce(member());
    db.agentActivation.findUnique.mockResolvedValueOnce({ securityCleared: false });
    db.user.findUnique.mockResolvedValueOnce({ role: "user" });
    const context = { ...agent };
    const access = await agentAccess(context);
    expect(await agentAccess(context)).toBe(access);

    const listed = await listAgentIdeas(scope, new URLSearchParams("security=true"), access.db);
    expect(listed.items.map((item) => [item.number, item.security, item.typeName])).toEqual([[7, { severity: "high" }, "Security"]]);
    const all = await listAgentIdeas(scope, new URLSearchParams(), access.db);
    expect(all.items.map((item) => item.security)).toEqual([{ severity: "high" }, null]);
    expect(await readAgentIdea(scope, "7", access.db)).toMatchObject({ number: 7, security: { severity: "high" } });
    await expect(listAgentIdeas(scope, new URLSearchParams("security=yes"), access.db)).rejects.toMatchObject({ status: 400 });
  });

  it("finds no security work, in lists or by number, when its owner may not see it", async () => {
    holdIdeas();
    db.membership.findUnique.mockResolvedValueOnce(member([SECURITY]));
    db.agentActivation.findUnique.mockResolvedValueOnce({ securityCleared: false });
    db.user.findUnique.mockResolvedValueOnce({ role: "user" });
    const access = await agentAccess({ ...agent });

    expect((await listAgentIdeas(scope, new URLSearchParams("security=true"), access.db)).items).toEqual([]);
    expect((await listAgentIdeas(scope, new URLSearchParams(), access.db)).items.map((item) => item.number)).toEqual([8]);
    await expect(readAgentIdea(scope, "7", access.db)).rejects.toMatchObject({ status: 404 });
    expect(await readAgentIdea(scope, "8", access.db)).toMatchObject({ number: 8, security: null });
  });

  it("hears no events about work it may not see", async () => {
    const viewer: CategoryViewer = { all: false, hiddenTypeIds: [SECURITY], reporterId: "owner1" };
    const scoped = { bug: { findMany: vi.fn(async () => [{ id: "bug-ok" }]) }, idea: { findMany: vi.fn(async () => [{ id: "idea-ok" }]) } };
    db.$extends.mockReturnValueOnce(scoped);
    const rows = [
      { id: "e1", bugId: "bug-ok", payload: {} },
      { id: "e2", bugId: "bug-secret", payload: {} },
      { id: "e3", bugId: null, payload: { ideaId: "idea-ok" } },
      { id: "e4", bugId: null, payload: { ideaId: "idea-secret" } },
      { id: "e5", bugId: null, payload: { projectId: "p1" } },
    ];
    expect((await visibleEvents(viewer, rows)).map((row) => row.id)).toEqual(["e1", "e3", "e5"]);
  });
});

describe("security findings", () => {
  const finding = { organisationId: ORG, reporterId: REPORTER };

  it("are seen by who may see the Security type, and by who reported them", async () => {
    expect(await canViewFinding(finding, EVERY_CATEGORY)).toBe(true);
    expect(await canViewFinding(finding, { all: false, hiddenTypeIds: [MARKETING], reporterId: "member" })).toBe(true);
    expect(await canViewFinding(finding, { all: false, hiddenTypeIds: [SECURITY], reporterId: "member" })).toBe(false);
    expect(await canViewFinding(finding, { all: false, hiddenTypeIds: [SECURITY], reporterId: REPORTER })).toBe(true);
  });

  it("leave the Security page empty but for your own reports when you may not see security work", async () => {
    expect(await findingAccessWhere({ all: false, hiddenTypeIds: [SECURITY], reporterId: "member" }, ORG)).toEqual({ reporterId: "member" });
    expect(await findingAccessWhere({ all: false, hiddenTypeIds: [SECURITY], reporterId: null }, ORG)).toEqual({ id: { in: [] } });
    expect(await findingAccessWhere(EVERY_CATEGORY, ORG)).toEqual({});
  });

  it("show their work's real title on the Security page", async () => {
    db.securityFinding.findMany.mockResolvedValueOnce([{
      id: "finding1", organisationId: ORG, reporterId: REPORTER, severity: "high", title: "Old copy",
      createdAt: new Date("2026-11-01T00:00:00Z"), disclosedAt: null, disclosedById: null,
      project: { name: "Web", slug: "web", organisation: { slug: "ziki" } },
      bug: { number: 7, title: "Invoices leak across workspaces", status: "open", substatus: "open" },
      idea: null,
    }]);
    db.project.findMany.mockResolvedValueOnce([]);
    const dashboard = await loadSecurityDashboard(ORG, EVERY_CATEGORY);
    expect(dashboard.open).toEqual([expect.objectContaining({ title: "Invoices leak across workspaces", ref: "#7" })]);
  });

  it("are filed in the organisation's Security type, made if it is missing", async () => {
    db.issueType.findFirst.mockResolvedValueOnce({ id: SECURITY });
    expect(await securityTypeIdFor(ORG)).toBe(SECURITY);
    db.issueType.findFirst.mockResolvedValueOnce(null);
    db.issueType.upsert.mockResolvedValueOnce({ id: "type-new" });
    expect(await securityTypeIdFor(ORG)).toBe("type-new");
    expect(db.issueType.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { organisationId_name: { organisationId: ORG, name: "Security" } },
      update: { security: true },
    }));
  });

  it("take only the four severities", () => {
    expect(SECURITY_SEVERITIES).toEqual(["critical", "high", "medium", "low"]);
    expect(isSecuritySeverity("high")).toBe(true);
    expect(isSecuritySeverity("urgent")).toBe(false);
    const base = { title: "Invoices leak across workspaces", description: "A long enough description of the problem.", summary: "Invoices leak across workspaces." };
    expect(createIdeaSchema.parse({ ...base, security: { severity: "critical" } }).security).toEqual({ severity: "critical" });
    expect(() => createIdeaSchema.parse({ ...base, security: { severity: "low", public: true } })).toThrow();
  });
});

describe("time to fix", () => {
  it("takes the median of whole days", () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([9, 1, 4])).toBe(4);
    expect(median([2, 4, 6, 10])).toBe(5);
  });
});
