import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  assertIndependentReviewer,
  ReviewerNotIndependentError,
  reviewerConflict,
  type ReviewedBug,
} from "@/lib/agents/independence";

const alice = "user-alice";
const aliceWorker = { id: "agent-alice-worker", ownerUserId: alice };
const aliceManager = { id: "agent-alice-manager", ownerUserId: alice };
const bobAgent = { id: "agent-bob", ownerUserId: "user-bob" };

/**
 * Independence (#owner-agents): an owner's agents may review the owner's own
 * work; only the agent holding the claim can't review its own.
 */

/** Alice's own ticket: she filed it, it is for her, and her worker agent holds the claim. */
const alicesOwnWork: ReviewedBug = {
  beneficiaryUserId: alice,
  reporterId: alice,
  assigneeId: alice,
  createdByAgent: { ownerUserId: alice },
  claims: [{ status: "active", releasedAt: null, agentId: aliceWorker.id, beneficiaryUserId: alice, dispatcherUserId: alice, agent: { ownerUserId: alice } }],
};

describe("reviewer independence (#owner-agents)", () => {
  it("lets the owner's other agents review the owner's own work: nothing is gated to other people", () => {
    expect(reviewerConflict(aliceManager, alicesOwnWork)).toBeNull();
    expect(() => assertIndependentReviewer(aliceManager, alicesOwnWork)).not.toThrow();
    expect(reviewerConflict(bobAgent, alicesOwnWork)).toBeNull();
  });

  it("refuses only the agent holding the claim, reviewing its own work", () => {
    expect(reviewerConflict(aliceWorker, alicesOwnWork)).toBe("own-claim");
    expect(() => assertIndependentReviewer(aliceWorker, alicesOwnWork)).toThrow(ReviewerNotIndependentError);
  });

  it("ignores claims that are released", () => {
    const released: ReviewedBug = { ...alicesOwnWork, claims: [{ ...alicesOwnWork.claims![0], releasedAt: new Date() }] };
    expect(reviewerConflict(aliceWorker, released)).toBeNull();
  });
});
