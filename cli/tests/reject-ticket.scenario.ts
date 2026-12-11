import { describe, expect, it } from "vitest";
import { recordTicketReview } from "@/lib/ticket-review";
import { fileTicket, ok, ownerOf } from "./helpers";

/**
 * Rejecting a ticket (#jev-review). Jev holds a ticket it won't open for people to review; agents have no say in it,
 * and one person's rejection closes it as rejected.
 */
describe("a person rejects a ticket held for review", () => {
  it("holds it in Feedback, and closes it as rejected on one person's rejection", async () => {
    const id = await fileTicket("ada", "CLI reject: make the logo spin forever", { held: true });
    const held = (await ok("bob", "get-issue", { id })).issue;
    expect(held).toMatchObject({ status: "feedback", substatus: expect.stringMatching(/^needs_(escalated_)?review$/) });

    const rejected = await recordTicketReview({ user: await ownerOf("bob"), bugId: id, decision: "reject", note: "It distracts from the work." });
    expect(rejected).toMatchObject({ substatus: "closed", approved: false });
    expect((await ok("cara", "get-issue", { id })).issue).toMatchObject({ status: "closed", closeReason: "rejected" });
  });
});
