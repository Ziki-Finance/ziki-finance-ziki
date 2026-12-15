import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/ticket-review", () => ({ fileVettedTicket: vi.fn() }));

import { fileVettedTicket } from "@/lib/ticket-review";
import { listFixProjects, sendCheckFindings } from "./fix";

const client = { userId: "u1", organisationId: "o1", superAdmin: false };
const selection = { checkId: "c1", projectId: "p1", resultIds: ["r1"] };

const tx = {
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  project: { findFirst: vi.fn() },
  securityCheck: { update: vi.fn() },
  securityCheckResult: { findMany: vi.fn(), update: vi.fn() },
  issueType: { findFirst: vi.fn() },
  securityFinding: { create: vi.fn() },
};
/** The report's results being sent. */
let resultRows: unknown[] = [];
const db = { $transaction: vi.fn((work: (client: typeof tx) => unknown) => work(tx)) };
const send = (input = selection) => sendCheckFindings(client, input, db as never);

beforeEach(() => {
  vi.clearAllMocks();
  tx.$queryRaw.mockResolvedValue([{ postedAt: new Date(), projectId: null }]);
  tx.$executeRaw.mockResolvedValue(1);
  tx.project.findFirst.mockResolvedValue({ slug: "web", organisation: { slug: "ziki" } });
  resultRows = [{ id: "r1", checkId: "c1", severity: "high", finding: null }];
  tx.securityCheckResult.findMany.mockImplementation(async () => resultRows);
  tx.issueType.findFirst.mockResolvedValue({ id: "type-security" });
  tx.securityFinding.create.mockResolvedValue({ id: "f1" });
  vi.mocked(fileVettedTicket).mockResolvedValue({ issueId: "i1", issueNumber: 42 });
});

describe("Fix on Ziki", () => {
  it("sends every selected finding, with nothing to pay", async () => {
    resultRows = [
      { id: "r1", checkId: "c1", severity: "high", finding: null },
      { id: "r2", checkId: "c1", severity: "low", finding: null },
    ];

    await expect(send({ ...selection, resultIds: ["r1", "r2"] })).resolves.toMatchObject({ ok: true, created: 2, reused: 0 });
    expect(fileVettedTicket).toHaveBeenCalledTimes(2);
  });

  it("offers projects for a posted report", async () => {
    const lookup = {
      securityCheck: { findFirst: vi.fn().mockResolvedValue({ postedAt: new Date(), projectId: null, target: { value: "hotels.ng" } }) },
      project: { findMany: vi.fn().mockResolvedValue([{ id: "p1", name: "Web", siteUrl: "https://ziki.dev", stagingUrl: null }]) },
    };
    // Not the workspace's own site: no project is matched, so the panel suggests a new one named after it.
    await expect(listFixProjects(client, "c1", lookup as never)).resolves.toEqual({
      projectId: null, projects: [{ id: "p1", name: "Web" }], site: "hotels.ng", match: null,
    });
    expect(lookup.securityCheck.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "c1", requestedById: "u1", organisationId: "o1" },
    }));
  });

  it("sends ready findings before the whole report is posted (16 Nov call)", async () => {
    tx.$queryRaw.mockResolvedValue([{ postedAt: null, projectId: null }]);
    await send();
    // Not refused for being unposted: it goes on to check the project, as for a posted report.
    expect(tx.project.findFirst).toHaveBeenCalled();
  });

  it("lists projects before the report is posted, so ready findings can be sent", async () => {
    const lookup = {
      securityCheck: { findFirst: vi.fn().mockResolvedValue({ postedAt: null, projectId: null, target: { value: "www.ziki.dev" } }) },
      project: { findMany: vi.fn().mockResolvedValue([{ id: "p1", name: "Web", siteUrl: "https://ziki.dev", stagingUrl: null }]) },
    };
    // The workspace's own site (ziki.dev, "www." ignored): its project is picked by default.
    await expect(listFixProjects(client, "c1", lookup as never)).resolves.toEqual({ projects: [{ id: "p1", name: "Web" }], projectId: null, site: "www.ziki.dev", match: "p1" });
  });

  it("lists no projects for a check that isn't the requester's", async () => {
    const lookup = { securityCheck: { findFirst: vi.fn().mockResolvedValue(null) }, project: { findMany: vi.fn() } };
    await expect(listFixProjects(client, "c1", lookup as never)).resolves.toBeNull();
    expect(lookup.project.findMany).not.toHaveBeenCalled();
  });

  it("scopes the locked check to the requester and workspace", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    await expect(send()).resolves.toMatchObject({ ok: false });
    const [sql, ...params] = tx.$queryRaw.mock.calls[0];
    expect(sql.join(" ")).toContain('AND "requestedById"');
    expect(sql.join(" ")).toContain("FOR NO KEY UPDATE");
    expect(params).toEqual(["c1", "o1", "u1"]);
    expect(tx.project.findFirst).not.toHaveBeenCalled();
  });

  it("rejects a destination outside the workspace or without access", async () => {
    tx.project.findFirst.mockResolvedValue(null);
    await expect(send()).resolves.toMatchObject({ ok: false });
    expect(tx.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: "p1", organisationId: "o1", archivedAt: null,
        organisation: { archivedAt: null, memberships: { some: { userId: "u1" } } },
      },
    }));
    expect(fileVettedTicket).not.toHaveBeenCalled();
  });

  it("rejects a mixed batch with unrelated results before making any writes", async () => {
    await expect(send({ ...selection, resultIds: ["r1", "other-check-result"] })).resolves.toMatchObject({ ok: false });
    expect(tx.securityCheckResult.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ["r1", "other-check-result"] }, OR: [{ checkId: "c1" }, { recheckItem: { checkId: "c1" }, NOT: { recheckState: "fixed" } }] },
    }));
    expect(fileVettedTicket).not.toHaveBeenCalled();
    expect(tx.securityCheck.update).not.toHaveBeenCalled();
  });

  it("a rescan sends an earlier finding still there with its own, copied from the scan that found it (18 Nov)", async () => {
    resultRows = [
      { id: "r1", checkId: "c1", severity: "high", finding: null },
      { id: "old1", checkId: "c0", severity: "medium", finding: null },
    ];

    await expect(send({ ...selection, resultIds: ["r1", "old1"] })).resolves.toMatchObject({ ok: true, created: 2 });
    // Each finding's text is copied from the scan that found it, then onto its ticket.
    expect(tx.$executeRaw.mock.calls.map((call) => call.slice(1))).toEqual([["f1", "r1", "c1"], ["i1", "f1"], ["f1", "old1", "c0"], ["i1", "f1"]]);
  });

  it("keeps the first destination on subsequent submissions", async () => {
    tx.$queryRaw.mockResolvedValue([{ postedAt: new Date(), projectId: "p2" }]);
    await expect(send()).resolves.toMatchObject({ ok: false, error: expect.stringContaining("already has a destination") });
    expect(fileVettedTicket).not.toHaveBeenCalled();
  });

  it("files an Open ticket in the Security type with the result's text and reuses the result link on repeat submissions", async () => {
    await expect(send({ ...selection, resultIds: ["r1", "r1"] })).resolves.toEqual({
      ok: true, created: 1, reused: 0, issues: [{ resultId: "r1", number: 42, href: "/ziki/web/42" }],
    });
    expect(fileVettedTicket).toHaveBeenCalledWith(tx, expect.objectContaining({
      organisationId: "o1", projectId: "p1", userId: "u1", typeId: "type-security",
    }));
    expect(tx.$executeRaw.mock.calls.map((call) => call.slice(1))).toEqual([["f1", "r1", "c1"], ["i1", "f1"]]);
    expect(tx.securityCheckResult.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { findingId: "f1" } });
    expect(tx.securityCheck.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { projectId: "p1" } });

    tx.$queryRaw.mockResolvedValue([{ postedAt: new Date(), projectId: "p1" }]);
    resultRows = [{ id: "r1", checkId: "c1", severity: "high", finding: { bug: { number: 42 } } }];
    await expect(send()).resolves.toEqual({ ok: true, created: 0, reused: 1, issues: [{ resultId: "r1", number: 42, href: "/ziki/web/42" }] });
    expect(fileVettedTicket).toHaveBeenCalledTimes(1);
    expect(tx.securityFinding.create).toHaveBeenCalledTimes(1);
  });

  it("propagates a filing failure so the transaction rolls back", async () => {
    vi.mocked(fileVettedTicket).mockRejectedValueOnce(new Error("Filing failed"));
    await expect(send()).rejects.toThrow("Filing failed");
    expect(tx.securityCheckResult.update).not.toHaveBeenCalled();
    expect(tx.securityCheck.update).not.toHaveBeenCalled();
  });
});
