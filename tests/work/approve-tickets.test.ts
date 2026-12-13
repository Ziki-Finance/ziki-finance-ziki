import { beforeEach, describe, expect, it, vi } from "vitest";

const { bugFindMany, confirmWorkAction, approvePlanAction } = vi.hoisted(() => ({ bugFindMany: vi.fn(), confirmWorkAction: vi.fn(), approvePlanAction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { bug: { findMany: bugFindMany } } }));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: vi.fn(async () => ({ id: "user-1" })) }));
vi.mock("@/app/actions/human-steps", () => ({ confirmWorkAction }));
vi.mock("@/app/actions/ticket-plan", () => ({ approvePlanAction }));

import { approveTicketsAction } from "@/app/actions/approve-tickets";
import { approvableTickets } from "@/lib/approvable-tickets";

const PR = "https://github.com/acme/web/pull/7";
const delivered = { id: "bug-1", number: 1, substatus: "requires_review", pullRequestUrl: PR };
const version = { number: 2, designs: [], variantChoices: [], designApprovedAt: null };
const planned = { id: "bug-2", number: 2, status: "open", jevResult: null, plans: [{ id: "plan-1", versions: [version], approvals: [] as { version: number }[] }] };

beforeEach(() => {
  vi.clearAllMocks();
  confirmWorkAction.mockResolvedValue({ ok: true });
  approvePlanAction.mockResolvedValue({ ok: true });
});

describe("approving many tickets (#1737)", () => {
  it("confirms each delivered ticket as its own Confirm does, and never past a warning", async () => {
    bugFindMany.mockImplementation(async ({ where }) => [{ ...delivered, id: where.AND[0].id }]);
    confirmWorkAction.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ warning: "GitHub says this pull request is still open, not merged." }).mockResolvedValueOnce({ error: "Only members." });
    const seen = `requires_review ${PR}`;
    const result = await approveTicketsAction("needs", ["a", "b", "c"].map((id) => ({ id, seen })));
    expect(result).toEqual({
      approved: ["a"],
      skipped: [{ id: "b", reason: expect.stringContaining("still open") }, { id: "c", reason: "Only members." }],
    });
    expect(confirmWorkAction.mock.calls).toEqual([["a"], ["b"], ["c"]]);
  });

  it("skips a ticket that left the section or whose delivery or plan changed", async () => {
    bugFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...delivered, pullRequestUrl: `${PR}1` }]);
    const left = await approveTicketsAction("needs", [{ id: "a", seen: `requires_review ${PR}` }, { id: "b", seen: `requires_review ${PR}` }]);
    expect(left.approved).toEqual([]);
    expect(left.skipped.map((ticket) => ticket.id)).toEqual(["a", "b"]);
    bugFindMany.mockResolvedValueOnce([planned]);
    expect((await approveTicketsAction("waiting", [{ id: "bug-2", seen: "plan-1 1" }])).skipped).toHaveLength(1);
    expect(confirmWorkAction).not.toHaveBeenCalled();
    expect(approvePlanAction).not.toHaveBeenCalled();
  });

  it("in Todo offers the plans whose current version you haven't approved, and approves that plan", async () => {
    const plan = planned.plans[0];
    const db = { bug: { findMany: bugFindMany } } as never;
    bugFindMany.mockResolvedValueOnce([planned, { ...planned, id: "old", plans: [{ ...plan, approvals: [{ version: 1 }] }] }, { ...planned, id: "mine", plans: [{ ...plan, approvals: [{ version: 2 }] }] }]);
    expect((await approvableTickets(db, "waiting", {}, "user-1")).map((ticket) => ticket.id)).toEqual(["bug-2", "old"]);
    bugFindMany.mockResolvedValueOnce([planned]);
    expect(await approveTicketsAction("waiting", [{ id: "bug-2", seen: "plan-1 2" }])).toEqual({ approved: ["bug-2"], skipped: [] });
    expect(approvePlanAction).toHaveBeenCalledWith("bug-2", "plan-1", true);
  });

  it("goes on with the rest when one ticket fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    bugFindMany.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([delivered]);
    const result = await approveTicketsAction("needs", [{ id: "a", seen: "" }, { id: "bug-1", seen: `requires_review ${PR}` }]);
    expect(result.approved).toEqual(["bug-1"]);
    expect(result.skipped.map((ticket) => ticket.id)).toEqual(["a"]);
  });
});
