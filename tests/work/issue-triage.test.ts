import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { defaultTypesMissing } from "@/lib/issue-types";
import { recordReproduction, triageTicket } from "@/lib/issue-triage";
import { triagePending, triagePriorityOf } from "@/lib/triage-labels";

/** Triage: what counts as pending, who it is refused for, and what it writes. */

const TYPES = [
  { id: "t-bug", name: "Bug", description: null },
  { id: "t-sec", name: "Security", description: null },
];
const INPUT = { type: "bug", priority: "high", severity: "major", domain: "ux" } as const;

function fakeTx(bug: { status: string; track: string; triagedAt: Date | null } | null) {
  const tx = {
    $queryRaw: vi.fn(),
    bug: { findFirst: vi.fn().mockResolvedValue(bug), update: vi.fn() },
    issueType: { findMany: vi.fn().mockResolvedValue(TYPES) },
    bugActivity: { create: vi.fn() },
    ticketReproduction: { create: vi.fn().mockResolvedValue({ id: "r1" }) },
  };
  return tx;
}
const run = (tx: ReturnType<typeof fakeTx>, input: Parameters<typeof triageTicket>[4] = INPUT, viewer: Parameters<typeof triageTicket>[3] = { all: true }) =>
  triageTicket(tx as never, { id: "b1", organisationId: "o1" }, { userId: "u1", agentId: "a1" }, viewer, input);

describe("triage pending", () => {
  it("is an Open product ticket nobody has triaged", () => {
    expect(triagePending({ status: "open", track: "product", triagedAt: null })).toBe(true);
    expect(triagePending({ status: "open", track: "security", triagedAt: null })).toBe(true);
    expect(triagePending({ status: "open", track: "marketing", triagedAt: null })).toBe(false);
    expect(triagePending({ status: "feedback", track: "product", triagedAt: null })).toBe(false);
    expect(triagePending({ status: "open", track: "product", triagedAt: new Date() })).toBe(false);
  });
  it("names a stored level, except the one triage has no name for", () => {
    expect([5, 4, 3, 2, 1, null].map(triagePriorityOf)).toEqual(["critical", "high", "medium", "low", null, null]);
  });
});

describe("triageTicket", () => {
  it("sets the type by name, the one priority and the rest, and says so in the history", async () => {
    const tx = fakeTx({ status: "open", track: "product", triagedAt: null });
    expect(await run(tx)).toEqual({ ok: true, typeId: "t-bug", typeName: "Bug" });
    expect(tx.bug.update.mock.calls[0][0].data).toMatchObject({ typeId: "t-bug", priority: 4, priorityVoteCount: 0, severity: "major", domain: "ux", triagedById: "u1", triagedByAgentId: "a1" });
    expect(tx.bugActivity.create.mock.calls[0][0].data).toMatchObject({ type: "triaged", summary: "triaged this: Bug, High priority, Major severity, UX domain" });
  });
  it("refuses a ticket that isn't Open, marketing work, and a type it can't use", async () => {
    expect(await run(fakeTx({ status: "in_progress", track: "product", triagedAt: null }))).toMatchObject({ ok: false, status: 409, error: "not_open" });
    expect(await run(fakeTx({ status: "open", track: "marketing", triagedAt: null }))).toMatchObject({ ok: false, status: 422, error: "wrong_track" });
    const open = { status: "open", track: "product", triagedAt: null };
    expect(await run(fakeTx(open), { ...INPUT, type: "Banana" })).toMatchObject({ ok: false, error: "invalid_type", types: ["Bug", "Security"] });
    // A type the viewer may not see isn't offered or taken.
    expect(await run(fakeTx(open), { ...INPUT, type: "Security" }, { all: false, hiddenTypeIds: ["t-sec"], reporterId: null })).toMatchObject({ ok: false, error: "invalid_type", types: ["Bug"] });
  });
});

it("records a reproduction with its comment and a history entry", async () => {
  const tx = fakeTx(null);
  await recordReproduction(tx as never, { bugId: "b1", commentId: "c1", result: "not_reproduced", actor: { userId: "u1", agentId: null } });
  expect(tx.ticketReproduction.create.mock.calls[0][0].data).toEqual({ bugId: "b1", commentId: "c1", result: "not_reproduced", userId: "u1", agentId: null });
  expect(tx.bugActivity.create.mock.calls[0][0].data.summary).toBe("recorded this as not reproduced");
});

it("gives an organisation its default types until it has one of its own", () => {
  expect(defaultTypesMissing([])).toBe(true);
  expect(defaultTypesMissing(["Security", "General"])).toBe(true);
  expect(defaultTypesMissing(["Security", "Bug"])).toBe(false);
});
