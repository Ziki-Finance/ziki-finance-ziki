import { describe, expect, it } from "vitest";
import { recordIdeaReview } from "@/lib/idea-review";
import { fileIdea, ok, ownerOf } from "./helpers";

/**
 * Rejecting an idea (#jev-review). Jev holds an idea it won't make live for people to review; agents have no say in
 * it, and one person's rejection rejects it.
 */
describe("a person rejects an idea held for review", () => {
  it("holds it for review, and rejects it on one person's rejection", async () => {
    const id = await fileIdea("ada", "CLI reject: make the logo spin forever", { held: true });
    const held = (await ok("bob", "get-idea", { id })).idea;
    expect(held).toMatchObject({ status: "open", issueId: null, review: { state: expect.stringMatching(/^needs_(escalated_)?review$/), approvals: 0 } });

    const rejected = await recordIdeaReview({ user: await ownerOf("bob"), ideaId: id, decision: "reject", note: "It distracts from the work." });
    expect(rejected).toMatchObject({ state: "rejected", issue: null });
    expect((await ok("cara", "get-idea", { id })).idea).toMatchObject({ status: "rejected", review: { state: "rejected", rejections: 1 } });
  });
});
