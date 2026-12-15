import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const prismaMock = vi.hoisted(() => {
  const mock = {
    securityTarget: { findUnique: vi.fn(), create: vi.fn() },
    securityCheck: { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    securityCheckResult: { findMany: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  };
  mock.$transaction.mockImplementation((run: (tx: typeof mock) => unknown) => run(mock));
  return mock;
});
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { addTargetAndCheck, agentReportOf, listWorkspaceChecks, newOwnershipToken, nextStepPath, parseSiteFilter, scanStage, siteStage } from "./entry";

const site = { kind: "website" as const, value: "settle.ng", input: "https://settle.ng" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("addTargetAndCheck (#security-checks part 1)", () => {
  it("stores a new target and starts its check, with the proof step off", async () => {
    prismaMock.securityTarget.findUnique.mockResolvedValue(null);
    prismaMock.securityTarget.create.mockResolvedValue({ id: "t1", verifiedAt: null });
    prismaMock.securityCheck.findFirst.mockResolvedValue(null);
    prismaMock.securityCheck.create.mockResolvedValue({ id: "c1" });

    const added = await addTargetAndCheck("org1", "u1", site);

    expect(added).toEqual({ targetId: "t1", checkId: "c1", verified: false, reused: false });
    const created = prismaMock.securityTarget.create.mock.calls[0][0].data;
    expect(created).toMatchObject({ organisationId: "org1", kind: "website", value: "settle.ng", input: "https://settle.ng", addedById: "u1" });
    expect(created.ownershipToken).toMatch(/^ziki-verify-[0-9a-f]{32}$/);
    expect(prismaMock.securityCheck.create.mock.calls[0][0].data).toEqual({
      organisationId: "org1", targetId: "t1", requestedById: "u1", status: "queued",
    });
  });

  it("waits for ownership only while the proof step is switched on", async () => {
    vi.stubEnv("SECURITY_OWNERSHIP_PROOF_REQUIRED", "true");
    prismaMock.securityTarget.findUnique.mockResolvedValue(null);
    prismaMock.securityTarget.create.mockResolvedValue({ id: "t1", verifiedAt: null });
    prismaMock.securityCheck.findFirst.mockResolvedValue(null);
    prismaMock.securityCheck.create.mockResolvedValue({ id: "c1" });

    await addTargetAndCheck("org1", "u1", site);

    expect(prismaMock.securityCheck.create.mock.calls[0][0].data.status).toBe("awaiting_ownership");
    vi.unstubAllEnvs();
  });

  it("reuses the workspace's target, and a proven target skips straight to queued", async () => {
    prismaMock.securityTarget.findUnique.mockResolvedValue({ id: "t1", verifiedAt: new Date() });
    prismaMock.securityCheck.findFirst.mockResolvedValue(null);
    prismaMock.securityCheck.create.mockResolvedValue({ id: "c2" });

    const added = await addTargetAndCheck("org1", "u1", site);

    expect(prismaMock.securityTarget.create).not.toHaveBeenCalled();
    expect(prismaMock.securityCheck.create.mock.calls[0][0].data.status).toBe("queued");
    expect(added).toMatchObject({ checkId: "c2", verified: true, reused: false });
  });

  it("reuses the person's own unfinished check instead of opening a second one", async () => {
    prismaMock.securityTarget.findUnique.mockResolvedValue({ id: "t1", verifiedAt: null });
    prismaMock.securityCheck.findFirst.mockResolvedValue({ id: "c-open" });

    const added = await addTargetAndCheck("org1", "u1", site);

    expect(added).toEqual({ targetId: "t1", checkId: "c-open", verified: false, reused: true });
    expect(prismaMock.securityCheck.create).not.toHaveBeenCalled();
    expect(prismaMock.securityCheck.findFirst.mock.calls[0][0].where).toMatchObject({
      targetId: "t1", organisationId: "org1", requestedById: "u1", status: { notIn: expect.arrayContaining(["done", "cancelled"]) },
    });
  });

  it("uses the winner when two people add the same target at once", async () => {
    prismaMock.securityTarget.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "t-won", verifiedAt: null });
    prismaMock.securityTarget.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "test" }),
    );
    prismaMock.securityCheck.findFirst.mockResolvedValue(null);
    prismaMock.securityCheck.create.mockResolvedValue({ id: "c3" });

    const added = await addTargetAndCheck("org1", "u1", site);
    expect(added.targetId).toBe("t-won");
  });

  it("makes a different token every time", () => {
    expect(newOwnershipToken()).not.toBe(newOwnershipToken());
  });
});


describe("nextStepPath", () => {
  it("goes back to the Security page for every new check while the proof step is off", () => {
    expect(nextStepPath({ targetId: "t1", checkId: "c1", verified: false })).toBe("/security?check=c1");
    expect(nextStepPath({ targetId: "t1", checkId: "c1", verified: true })).toBe("/security?check=c1");
  });

  it("sends an unproven target to show it's yours only while the proof step is on", () => {
    vi.stubEnv("SECURITY_OWNERSHIP_PROOF_REQUIRED", "true");
    expect(nextStepPath({ targetId: "t1", checkId: "c1", verified: false })).toBe("/security/targets/t1/verify");
    vi.unstubAllEnvs();
  });
});

describe("agentReportOf (a posted scan's card)", () => {
  it("lists findings worst first, then by id, and says which are moved", () => {
    const report = agentReportOf("Two things.", [
      { id: "b", severity: "low", title: "Low one", findingId: null },
      { id: "d", severity: "high", title: "High two", findingId: "f1" },
      { id: "c", severity: "high", title: "High one", findingId: null },
    ]);
    expect(report.summary).toBe("Two things.");
    expect(report.findings).toEqual([
      { id: "c", severity: "high", title: "High one", moved: false },
      { id: "d", severity: "high", title: "High two", moved: true },
      { id: "b", severity: "low", title: "Low one", moved: false },
    ]);
  });
});

describe("listWorkspaceChecks", () => {
  it("lists only the checks this person asked for, newest first, with how many findings are moved", async () => {
    const createdAt = new Date("2026-11-11T10:00:00Z");
    prismaMock.securityCheck.findMany.mockResolvedValue([
      { id: "c1", status: "queued", postedAt: null, createdAt, target: { id: "t1", kind: "website", value: "settle.ng", verifiedAt: null, previewSummary: null }, results: [] },
      { id: "c2", status: "done", postedAt: createdAt, createdAt, summary: "Two things.", target: { id: "t2", kind: "repo", value: "settle/app", verifiedAt: createdAt, previewSummary: null }, results: [{ id: "r1", severity: "high", title: "Secret in a file", findingId: "i1" }, { id: "r2", severity: "low", title: "No policy", findingId: null }] },
    ]);

    const rows = await listWorkspaceChecks("org1", "u1");

    const query = prismaMock.securityCheck.findMany.mock.calls[0][0];
    // A scan that was scanned again (#security-rescan) leaves the list, so each site shows once, as its newest scan.
    expect(query.where).toEqual({ organisationId: "org1", requestedById: "u1", nextCheck: { is: null } });
    expect(query.orderBy).toEqual({ createdAt: "desc" });
    // A finding's id, severity, title and whether it is moved (what the report page already shows its owner): never its description or how to fix it.
    expect(query.select.results).toEqual({ select: { id: true, severity: true, title: true, findingId: true } });
    expect(rows.map((r) => [r.id, r.verified, r.posted, r.findings, r.moved, r.preview])).toEqual([
      ["c1", false, false, 0, 0, null],
      ["c2", true, true, 2, 1, null],
    ]);
    expect(rows.map(scanStage)).toEqual(["scanning", "in_app"]);
    // The agents' result only exists once the report is posted.
    expect(rows[0]!.agentReport).toBeNull();
    expect(rows[1]!.agentReport).toMatchObject({ summary: "Two things.", findings: [{ id: "r1", title: "Secret in a file", moved: true }, { id: "r2", moved: false }] });
  });
});

describe("siteStage and parseSiteFilter (Your sites sidebar)", () => {
  it("puts each site in one place", () => {
    expect(siteStage({ status: "awaiting_ownership", verified: false, posted: false })).toBe("prove");
    expect(siteStage({ status: "checking", verified: true, posted: false })).toBe("checking");
    expect(siteStage({ status: "done", verified: true, posted: true })).toBe("fix");
    expect(siteStage({ status: "cancelled", verified: true, posted: false })).toBe("cancelled");
  });

  it("falls back to all for anything unknown", () => {
    expect(parseSiteFilter("fix")).toBe("fix");
    expect(parseSiteFilter("nope")).toBe("all");
    expect(parseSiteFilter(undefined)).toBe("all");
  });
});
