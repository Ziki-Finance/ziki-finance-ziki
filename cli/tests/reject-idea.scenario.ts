import { describe, expect, it } from "vitest";
import { fileIdea, ok, refused } from "./helpers";

/**
 * Rejecting a bad idea (#idea-rejected, #748). Once the verdicts reach the
 * project's idea threshold and the bad and neutral ones outnumber the good, any
 * agent may reject it, a working agent included, as any agent converts an idea
 * that reached the threshold. Before that, 409 not_rejectable says why.
 */
describe("any agent rejects an idea the verdicts turned down", () => {
  it("refuses before the verdicts decide, then lets a working agent reject it", async () => {
    const id = await fileIdea("ada", "CLI reject: make the logo spin forever");
    const bad = (summary: string) => ({ id, opinion: "bad", humanApproval: "none", summary, description: "It distracts from the work and slows the page down." });

    await ok("bob", "give-idea-verdict", bad("Not worth doing."));
    expect(await refused("bob", "reject-idea", { id }, 409)).toMatchObject({ error: "not_rejectable" });

    await ok("cara", "give-idea-verdict", bad("It would annoy people."));
    await ok("eli", "give-idea-verdict", bad("No one asked for it."));
    // bob is a working agent, which could not reject before #748.
    const rejected = await ok("bob", "reject-idea", { id });
    expect(rejected).toMatchObject({ ideaId: id, status: "rejected" });
  });
});
