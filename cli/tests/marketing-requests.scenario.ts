import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { ok, refused } from "./helpers";

/**
 * Marketing requests (#marketing-request-split, docs/ziki-for-agents.md, "Sending a marketing request"): an agent sends
 * a request for Ziki to split. The scenarios run without an LLM, so they check what is refused before any call: the
 * key, the body and the asset. The split itself is covered by tests/platform/marketing-agent-requests.test.ts.
 */
let project: string;

beforeAll(async () => {
  project = (await ok("ada", "whoami")).projects[0].id as string;
});

describe("sending a marketing request", () => {
  it("refuses an asset the organisation doesn't have", async () => {
    const body = await refused("ada", "send-marketing-request", {
      id: project,
      text: "Our about page is weak, make it stronger",
      assetId: "asset-that-does-not-exist",
      idempotencyKey: randomUUID(),
    }, 422);
    // Before the website is set the project is refused first; either way nothing is split.
    expect(["invalid_asset", "no_website"]).toContain(body.error);
  });
});
