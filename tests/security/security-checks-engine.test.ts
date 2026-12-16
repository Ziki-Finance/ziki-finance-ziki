import { describe, expect, it, vi } from "vitest";

// The real network is never touched in tests; the AI is passed in as a fake.
vi.mock("@/lib/security-checks/ownership", () => ({ realNetwork: { get: vi.fn() } }));

import { pickAgentFor } from "@/lib/security-checks/assign";
import { coreParts, reportSummary } from "@/lib/security-checks/parts";
import {
  JOB_TIMEOUT_MINUTES,
  SecurityJobError,
  assignWaitingJobs,
  listAgentJobs,
  postReportIfComplete,
  reclaimStaleJobs,
  startCheck,
  startWaitingChecks,
  submitReport,
  sweepSecurityChecks,
} from "@/lib/security-checks/engine";

/** A fake Prisma client: every model method is a mock, and $transaction runs the callback on the same fake. */
function fakeDb() {
  const db = {
    securityCheck: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    securityCheckItem: { findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), create: vi.fn(), createMany: vi.fn(), count: vi.fn() },
    // A part holds no earlier findings to recheck unless a test says so.
    securityCheckResult: { createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn(), update: vi.fn() },
    agent: { findMany: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) => fn(db));
  return db;
}
type FakeDb = ReturnType<typeof fakeDb>;
const asDb = (db: FakeDb) => db as never;

const now = new Date("2026-11-12T10:00:00Z");
const verified = { verifiedAt: new Date("2026-11-12T09:00:00Z") };

function heldItem(overrides: Record<string, unknown> = {}) {
  return { id: "item1", kind: "check", status: "checking", agentId: "agentA", checkId: "check1", check: { status: "checking", target: verified }, ...overrides };
}


describe("who gets a part (#security-checks)", () => {
  const agents = [
    { id: "home", onCall: false, organisationIds: ["client"], openJobs: 0 },
    { id: "oncall-busy", onCall: true, organisationIds: [], openJobs: 1 },
    { id: "oncall", onCall: true, organisationIds: [], openJobs: 0 },
  ];

  it("gives on-call agents priority, then the client's own, then the least busy", () => {
    expect(pickAgentFor("client", agents, 2)?.id).toBe("oncall");
    expect(pickAgentFor("client", agents.filter((a) => !a.onCall), 2)?.id).toBe("home");
  });

  it("never exceeds an agent's open-part limit", () => {
    expect(pickAgentFor("client", [{ id: "full", onCall: true, organisationIds: ["client"], openJobs: 2 }], 2)).toBeNull();
  });

  it("only offers parts to cleared, unpaused agents seen recently", async () => {
    const db = fakeDb();
    db.agent.findMany.mockResolvedValue([]);
    expect(await assignWaitingJobs(asDb(db), now, "agentA")).toBe(0);
    const where = db.agent.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ owner: { securityClearedAt: { not: null } }, revokedAt: null, inactiveAt: null });
    expect(where.apiKeys.some.lastUsedAt.gte).toEqual(new Date(now.getTime() - 15 * 60 * 1000));
  });

  it("only considers the agent that asked", async () => {
    const db = fakeDb();
    db.agent.findMany.mockResolvedValue([]);
    await assignWaitingJobs(asDb(db), now, "agentA");
    expect(db.agent.findMany.mock.calls[0][0].where.id).toBe("agentA");
  });

  it("never hands parts out in the sweep, so an agent that doesn't ask for security work can't hold one (16 Nov call)", async () => {
    const db = fakeDb();
    db.securityCheck.findMany.mockResolvedValue([]);
    db.securityCheck.updateMany.mockResolvedValue({ count: 0 });
    db.securityCheckItem.findMany.mockResolvedValue([]);
    db.securityCheckItem.updateMany.mockResolvedValue({ count: 0 });
    db.securityCheckResult.findMany.mockResolvedValue([]);
    db.securityCheckResult.updateMany.mockResolvedValue({ count: 0 });
    db.agent.findMany.mockResolvedValue([{ id: "agentA", owner: { onCallAt: now }, activations: [], _count: { securityCheckItems: 0 } }]);
    const result = await sweepSecurityChecks(asDb(db), now);
    expect(result).not.toHaveProperty("assigned");
    expect(db.agent.findMany).not.toHaveBeenCalled();
    for (const [args] of db.securityCheckItem.updateMany.mock.calls) expect(args.data.status).not.toBe("checking");
  });

  it("gives a waiting part only while it is still free", async () => {
    const db = fakeDb();
    db.agent.findMany.mockResolvedValue([{ id: "agentA", owner: { onCallAt: now }, activations: [], _count: { securityCheckItems: 0 } }]);
    db.securityCheckItem.findMany.mockResolvedValue([
      { id: "j1", check: { organisationId: "client" } },
      { id: "j2", check: { organisationId: "client" } },
    ]);
    db.securityCheckItem.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await assignWaitingJobs(asDb(db), now, "agentA")).toBe(1);
    expect(db.securityCheckItem.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: "j1", status: "waiting", agentId: null },
      data: { status: "checking", agentId: "agentA", assignedAt: now },
    });
  });
});

describe("starting a check: the core checklist splits it", () => {
  it("claims the proven check, saves the core checklist and moves it to checking (18 Nov)", async () => {
    const db = fakeDb();
    db.securityCheck.updateMany.mockResolvedValue({ count: 1 });
    db.securityCheck.findUnique.mockResolvedValue({ target: { kind: "website", value: "settle.ng" } });
    db.agent.findMany.mockResolvedValue([]);
    expect(await startCheck(asDb(db), "check1", now)).toBe(true);
    // Proof is off, so the start asks nothing of the target (with it on, it also asks for verifiedAt).
    expect(db.securityCheck.updateMany.mock.calls[0][0].where).toMatchObject({ id: "check1" });
    expect(db.securityCheck.updateMany.mock.calls[0][0].where).not.toHaveProperty("target");
    const core = coreParts("website", "settle.ng");
    const saved = db.securityCheckItem.createMany.mock.calls[0][0].data;
    expect(saved.map((part: { title: string }) => part.title)).toEqual(core.map((part) => part.title));
    expect(saved[0]).toMatchObject({ checkId: "check1", kind: "check", title: core[0]!.title });
  });

  it("a rescan rechecks the open earlier findings and repeats the earlier scan's parts, with no new planning (#security-rescan, 18 Nov)", async () => {
    const db = fakeDb();
    db.securityCheck.updateMany.mockResolvedValue({ count: 1 });
    db.securityCheck.findUnique.mockResolvedValue({
      previousCheckId: "check0",
      organisationId: "org1",
      requestedById: "owner",
      targetId: "t1",
      target: { kind: "website", value: "settle.ng" },
    });
    db.securityCheckResult.findMany.mockResolvedValue([
      { id: "r1", title: "Admin page open", item: { title: "Admin pages" } },
      { id: "r2", title: "Debug page open", item: { title: "Admin pages" } },
      { id: "r3", title: "Session cookie not Secure", item: { title: "Cookies" } },
      // Sent to fix and still being fixed (18 Nov): not rechecked while its issue is worked on.
      { id: "r4", title: "Search built from input", item: { title: "Admin pages" }, finding: { bug: { status: "in_progress", isDeleted: false }, idea: null } },
      // Its issue is resolved: rechecked, which confirms the fix.
      { id: "r5", title: "Cookie readable by scripts", item: { title: "Cookies" }, finding: { bug: { status: "resolved", isDeleted: false }, idea: null } },
    ]);
    // The earlier scan's parts: its own recheck part, a core part, an extra the AI added, and one an agent added on a
    // rescan before this one (with that rescan's list of known findings still on it).
    db.securityCheckItem.findMany.mockResolvedValue([
      { title: "Recheck: Older area", instructions: "Answer each earlier finding." },
      { title: "Security headers", instructions: "Older wording for the headers." },
      { title: "Checkout page", instructions: "Look at the checkout page." },
      { title: "Status page", instructions: "Look at /status.\n\nAlready found on earlier scans of this site (old list):\n- Stale finding" },
    ]);
    db.securityCheckItem.create.mockResolvedValueOnce({ id: "recheck-admin" }).mockResolvedValueOnce({ id: "recheck-cookies" });
    expect(await startCheck(asDb(db), "rescan1", now)).toBe(true);

    // Only this person's earlier findings on the site that no rescan called fixed, never this check's own.
    const where = db.securityCheckResult.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ checkId: { not: "rescan1" }, check: { organisationId: "org1", requestedById: "owner", targetId: "t1" } });
    expect(where.OR).toEqual([{ recheckState: null }, { recheckState: "still_there" }]);
    expect(db.securityCheckItem.create.mock.calls.map(([call]) => call.data.title)).toEqual(["Recheck: Admin pages", "Recheck: Cookies"]);
    expect(db.securityCheckResult.updateMany.mock.calls.map(([call]) => [call.where.id.in, call.data.recheckItemId])).toEqual([
      [["r1", "r2"], "recheck-admin"],
      [["r3", "r5"], "recheck-cookies"],
    ]);

    // The earlier scan's parts are repeated: the core checklist first (today's wording), then its own extras. Its
    // recheck part isn't repeated.
    expect(db.securityCheckItem.findMany.mock.calls[0][0].where).toEqual({ checkId: "check0", kind: "check" });
    const saved: { title: string; instructions: string }[] = db.securityCheckItem.createMany.mock.calls[0][0].data;
    expect(saved.map((part) => part.title)).toEqual([...coreParts("website", "settle.ng").map((part) => part.title), "Checkout page", "Status page"]);
    expect(saved[0]!.instructions).not.toContain("Older wording");

    // Every part is told what was already found, the finding still being fixed included, so none is filed again as new.
    const status = saved.find((part) => part.title === "Status page")!;
    expect(status.instructions.startsWith("Look at /status.\n\nAlready found on earlier scans of this site")).toBe(true);
    expect(status.instructions).not.toContain("Stale finding");
    for (const part of saved) {
      expect(part.instructions).toContain("- Admin page open");
      expect(part.instructions).toContain("- Search built from input");
    }
  });

  it("puts a check whose split failed back to waiting at once, so the next sweep starts it, instead of leaving it stuck for ten minutes", async () => {
    const db = fakeDb();
    db.securityCheck.updateMany.mockResolvedValue({ count: 1 });
    db.securityCheck.findUnique.mockResolvedValue({ target: { kind: "website", value: "settle.ng" } });
    db.securityCheckItem.createMany.mockRejectedValue(new Error("database hiccup"));
    await expect(startCheck(asDb(db), "check1", now)).rejects.toThrow("database hiccup");

    // The last update is the give-back: still ours (splitting since this start), no parts saved, back to queued.
    const giveBack = db.securityCheck.updateMany.mock.calls.at(-1)![0];
    expect(giveBack.where).toMatchObject({ id: "check1", status: "splitting", startedAt: now, items: { none: { kind: "check" } } });
    expect(giveBack.data).toEqual({ status: "queued", startedAt: null });
  });

  it("starts a check still marked as waiting for proof while proof is off, and not when it is required", async () => {
    for (const [required, statuses] of [[false, ["queued", "awaiting_ownership"]], [true, ["queued"]]] as const) {
      vi.stubEnv("SECURITY_OWNERSHIP_PROOF_REQUIRED", required ? "true" : "false");
      const db = fakeDb();
      db.securityCheck.updateMany.mockResolvedValue({ count: 0 });
      await startCheck(asDb(db), "check1", now);
      expect(db.securityCheck.updateMany.mock.calls[0][0].where.OR[0]).toEqual({ status: { in: statuses } });
      db.securityCheck.findMany.mockResolvedValue([]);
      await startWaitingChecks(asDb(db), now);
      expect(db.securityCheck.findMany.mock.calls[0][0].where.OR[0]).toEqual({ status: { in: statuses } });
      vi.unstubAllEnvs();
    }
  });

  it("does nothing when another run already claimed it, or it isn't proven", async () => {
    const db = fakeDb();
    db.securityCheck.updateMany.mockResolvedValue({ count: 0 });
    expect(await startCheck(asDb(db), "check1", now)).toBe(false);
    expect(db.securityCheckItem.createMany).not.toHaveBeenCalled();
  });

});

describe("reporting a part", () => {
  const found = [{ severity: "high" as const, title: "Admin page open", description: "The /admin page loads with no login.", howToFix: "Require a signed-in admin for /admin." }];

  it("stores the results", async () => {
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem());
    db.securityCheckItem.updateMany.mockResolvedValue({ count: 1 });
    expect(await submitReport(asDb(db), "agentA", "item1", found, now)).toEqual({ checkId: "check1", results: 1, rechecked: 0, addedParts: 0 });
    expect(db.securityCheckResult.createMany.mock.calls[0][0].data[0]).toMatchObject({ checkId: "check1", itemId: "item1", severity: "high", howToFix: "Require a signed-in admin for /admin." });
  });

  it("saves the extra parts an agent asks for with its report: new titles only, a few per report, none past the check's ceiling", async () => {
    const asked = [
      { title: "Admin path /wp-admin", instructions: "Seen linked from the footer: check what it shows signed out." },
      { title: "login form: rate limits", instructions: "Already a part of this check, so this one is dropped." },
      { title: "Public API docs page", instructions: "Found at /docs: look for internal endpoints listed." },
      { title: "Old staging subdomain", instructions: "staging.example.com answers: check what it exposes." },
      { title: "One too many", instructions: "Past the three allowed per report, so it is not saved." },
    ];
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem());
    db.securityCheckItem.updateMany.mockResolvedValue({ count: 1 });
    db.securityCheckItem.findMany.mockResolvedValue([{ title: "Login form: rate limits" }, { title: "Cookies" }]);

    const out = await submitReport(asDb(db), "agentA", "item1", found, now, asked);

    expect(out).toEqual({ checkId: "check1", results: 1, rechecked: 0, addedParts: 3 });
    const saved = db.securityCheckItem.createMany.mock.calls[0][0].data;
    expect(saved.map((part: { title: string }) => part.title)).toEqual(["Admin path /wp-admin", "Public API docs page", "Old staging subdomain"]);
    expect(saved[0]).toMatchObject({ checkId: "check1", kind: "check" });

    // A check already at its ceiling takes none.
    const full = fakeDb();
    full.securityCheckItem.findUnique.mockResolvedValue(heldItem());
    full.securityCheckItem.updateMany.mockResolvedValue({ count: 1 });
    full.securityCheckItem.findMany.mockResolvedValue(Array.from({ length: 40 }, (_, i) => ({ title: "Part " + i })));
    expect((await submitReport(asDb(full), "agentA", "item1", [], now, asked)).addedParts).toBe(0);
    expect(full.securityCheckItem.createMany).not.toHaveBeenCalled();
  });

  it("a rescan's recheck part answers for its earlier findings: fixed only when said, one left out stays still there, a stranger's id is refused (#security-rescan)", async () => {
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem({ checkId: "rescan1" }));
    db.securityCheckItem.updateMany.mockResolvedValue({ count: 1 });
    db.securityCheckResult.findMany.mockResolvedValue([{ id: "r1" }, { id: "r2" }]);

    const out = await submitReport(asDb(db), "agentA", "item1", [], now, [], [{ id: "r1", state: "fixed", note: "/admin now asks for a login." }]);

    expect(out).toMatchObject({ checkId: "rescan1", results: 0, rechecked: 2 });
    const saved = new Map(db.securityCheckResult.update.mock.calls.map(([call]) => [call.where.id, call.data]));
    expect(saved.get("r1")).toMatchObject({ recheckState: "fixed", recheckNote: "/admin now asks for a login.", recheckCheckId: "rescan1", recheckedAt: now });
    expect(saved.get("r2")).toMatchObject({ recheckState: "still_there", recheckCheckId: "rescan1" });

    const stray = fakeDb();
    stray.securityCheckItem.findUnique.mockResolvedValue(heldItem());
    stray.securityCheckResult.findMany.mockResolvedValue([{ id: "r1" }]);
    await expect(submitReport(asDb(stray), "agentA", "item1", [], now, [], [{ id: "someone-elses", state: "fixed" }])).rejects.toMatchObject({ status: 400 });
    expect(stray.securityCheckResult.update).not.toHaveBeenCalled();

    // A recheck part takes no new results (18 Nov): re-filing the earlier findings listed every problem twice.
    const refiled = fakeDb();
    refiled.securityCheckItem.findUnique.mockResolvedValue(heldItem({ checkId: "rescan1" }));
    refiled.securityCheckItem.updateMany.mockResolvedValue({ count: 1 });
    refiled.securityCheckResult.findMany.mockResolvedValue([{ id: "r1" }]);
    const copy = [{ severity: "medium" as const, title: "No Content Security Policy", description: "Same as before.", howToFix: "Add one." }];
    await expect(submitReport(asDb(refiled), "agentA", "item1", copy, now, [], [{ id: "r1", state: "still_there" }])).rejects.toMatchObject({ status: 400, code: "recheck_only" });
    expect(refiled.securityCheckResult.createMany).not.toHaveBeenCalled();
    expect(refiled.securityCheckItem.updateMany).not.toHaveBeenCalled();

    // Any other part of a rescan can't file an earlier open finding again (18 Nov), whatever its casing or spacing;
    // something new is saved as usual.
    const rescanPart = heldItem({ checkId: "rescan1", check: { status: "checking", target: verified, previousCheckId: "check0", organisationId: "org1", requestedById: "owner", targetId: "t1" } });
    const repeated = fakeDb();
    repeated.securityCheckItem.findUnique.mockResolvedValue(rescanPart);
    // Asked in turn: the part's own rechecks, this scan's code findings, then the earlier open findings.
    repeated.securityCheckResult.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "r1", title: "No Content Security Policy", item: { title: "Security headers" }, finding: null }]);
    const again = [{ severity: "medium" as const, title: "  no content  security policy. ", description: "Seen again.", howToFix: "Add one." }];
    await expect(submitReport(asDb(repeated), "agentA", "item1", again, now)).rejects.toMatchObject({ status: 400, code: "already_known" });
    expect(repeated.securityCheckResult.findMany.mock.calls[2]![0].where).toMatchObject({ checkId: { not: "rescan1" }, check: { organisationId: "org1", requestedById: "owner", targetId: "t1" } });
    expect(repeated.securityCheckResult.createMany).not.toHaveBeenCalled();
    expect(repeated.securityCheckItem.updateMany).not.toHaveBeenCalled();

    const fresh = fakeDb();
    fresh.securityCheckItem.findUnique.mockResolvedValue(rescanPart);
    fresh.securityCheckItem.updateMany.mockResolvedValue({ count: 1 });
    fresh.securityCheckItem.findMany.mockResolvedValue([]);
    fresh.securityCheckResult.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "r1", title: "No Content Security Policy", item: { title: "Security headers" }, finding: null }]);
    const newer = [{ severity: "low" as const, title: "robots.txt lists internal pages", description: "New.", howToFix: "Trim it." }];
    await expect(submitReport(asDb(fresh), "agentA", "item1", newer, now)).resolves.toMatchObject({ checkId: "rescan1", results: 1 });

    // On a first scan too, an agent can't file again what Ziki's own code checks already put in the list.
    const firstScan = fakeDb();
    firstScan.securityCheckItem.findUnique.mockResolvedValue(heldItem());
    firstScan.securityCheckResult.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ title: "No Content Security Policy" }]);
    await expect(submitReport(asDb(firstScan), "agentA", "item1", again, now)).rejects.toMatchObject({ status: 400, code: "already_known" });
    expect(firstScan.securityCheckResult.findMany.mock.calls[1]![0].where).toEqual({ checkId: "check1", item: { kind: "automatic" } });
    expect(firstScan.securityCheckResult.createMany).not.toHaveBeenCalled();
  });

  it("adds no parts when the part is no longer the agent's (a late report adds nothing)", async () => {
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem({ status: "waiting" }));
    await expect(
      submitReport(asDb(db), "agentA", "item1", found, now, [{ title: "Extra part", instructions: "Look at the extra path I saw." }]),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.securityCheckItem.createMany).not.toHaveBeenCalled();
  });

  it("shows an agent what the quick scan already saw on the site with each part, titles only", async () => {
    const db = fakeDb();
    db.agent.findMany.mockResolvedValue([]);
    db.securityCheckItem.findMany.mockResolvedValue([
      {
        id: "item1",
        title: "Cookies",
        instructions: "Look at Set-Cookie.",
        assignedAt: now,
        check: {
          id: "check1",
          target: {
            kind: "website",
            value: "settle.ng",
            previewSummary: { rows: [{ severity: "medium", label: "Security headers", title: "No HSTS", area: "headers" }] },
          },
        },
      },
    ]);

    const [job] = await listAgentJobs(asDb(db), "agentA", now);

    expect(job!.check).toEqual({ id: "check1", target: { kind: "website", value: "settle.ng", quickScan: [{ severity: "medium", area: "Security headers", title: "No HSTS" }] } });
    expect(JSON.stringify(job)).not.toContain("previewSummary");
  });

  it("refuses a late report after the part was taken back", async () => {
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem({ status: "waiting" }));
    await expect(submitReport(asDb(db), "agentA", "item1", found, now)).rejects.toMatchObject({ status: 409, code: "not_held" });
    expect(db.securityCheckResult.createMany).not.toHaveBeenCalled();
  });

  it("refuses work on a check whose target lost its ownership proof, when proof is required", async () => {
    vi.stubEnv("SECURITY_OWNERSHIP_PROOF_REQUIRED", "true");
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem({ check: { status: "checking", target: { verifiedAt: null } } }));
    await expect(submitReport(asDb(db), "agentA", "item1", [], now)).rejects.toBeInstanceOf(SecurityJobError);
    vi.unstubAllEnvs();
  });

  it("takes the work of a target with no proof while proof is off", async () => {
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem({ check: { status: "checking", target: { verifiedAt: null } } }));
    db.securityCheckItem.updateMany.mockResolvedValue({ count: 1 });
    expect(await submitReport(asDb(db), "agentA", "item1", found, now)).toEqual({ checkId: "check1", results: 1, rechecked: 0, addedParts: 0 });
  });

  it("serves no old split or collate jobs", async () => {
    const db = fakeDb();
    db.securityCheckItem.findUnique.mockResolvedValue(heldItem({ kind: "split" }));
    await expect(submitReport(asDb(db), "agentA", "item1", [], now)).rejects.toMatchObject({ status: 404 });
  });
});

describe("taking parts back", () => {
  it("returns parts not reported in time, and skips cancelled checks' and old split or collate jobs", async () => {
    const db = fakeDb();
    db.securityCheckItem.updateMany.mockResolvedValueOnce({ count: 2 }).mockResolvedValueOnce({ count: 1 });
    expect(await reclaimStaleJobs(asDb(db), now)).toEqual({ reclaimed: 2, skipped: 1 });
    expect(db.securityCheckItem.updateMany.mock.calls[0][0].where.assignedAt.lt).toEqual(new Date(now.getTime() - JOB_TIMEOUT_MINUTES * 60_000));
    expect(db.securityCheckItem.updateMany.mock.calls[1][0].where.OR).toContainEqual({ kind: { in: ["split", "collate"] } });
  });
});

describe("posting the report with its plain summary (#security-checks)", () => {
  it("waits while any part is open", async () => {
    const db = fakeDb();
    db.securityCheckItem.count.mockResolvedValueOnce(1).mockResolvedValueOnce(3);
    expect(await postReportIfComplete(asDb(db), "check1", now)).toBe(false);
    expect(db.securityCheck.updateMany).not.toHaveBeenCalled();
  });

  it("posts once every part is in: done, postedAt and the summary", async () => {
    const db = fakeDb();
    db.securityCheckItem.count.mockResolvedValueOnce(0).mockResolvedValueOnce(4);
    db.securityCheck.updateMany.mockResolvedValue({ count: 1 });
    db.securityCheck.findUnique.mockResolvedValue({ target: { kind: "website", value: "settle.ng" }, results: [{ severity: "high", title: "Admin page open" }], rechecked: [] });
    expect(await postReportIfComplete(asDb(db), "check1", now)).toBe(true);
    expect(db.securityCheck.updateMany.mock.calls[1][0]).toMatchObject({
      where: { id: "check1", status: "checking", postedAt: null, collatingAt: now },
      data: { status: "done", finishedAt: now, postedAt: now },
    });
    expect(db.securityCheck.updateMany.mock.calls[1][0].data.summary).toContain("1 high");
  });

  it("writes the summary from severities and titles only, never a finding's details or fix", () => {
    const results = [{ severity: "high", title: "Admin page open", description: "SECRET-DETAIL", howToFix: "SECRET-FIX" }] as never[];
    const summary = reportSummary({ value: "settle.ng" }, results);
    expect(summary).toContain("1 high");
    expect(summary).not.toContain("SECRET");
    expect(reportSummary({ value: "settle.ng" }, [])).toContain("didn't find any problems");
    expect(reportSummary({ value: "x.ng" }, [{ severity: "critical", title: "a" }, { severity: "low", title: "b" }])).toContain("1 critical, 1 low");
  });
});
