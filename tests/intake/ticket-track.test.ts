import { describe, expect, it } from "vitest";
import { marketingIdeaFieldsSchema } from "@/lib/validations/marketing";
import { reopenSubstatus, trackRules } from "@/lib/marketing/track";
import { demoteBlockers } from "@/lib/agent-api/demote-issue";

/** One ticket (#one-ticket): no confirmation step on either track, the marketing rationale, and demoting (#801). */
describe("the tracks once a ticket is approved", () => {
  it("opens product and marketing work alike: there is no confirmation step", () => {
    expect(trackRules("marketing").convertsTo).toBe("open");
    expect(trackRules("product").convertsTo).toBe("open");
  });

  it("reopens work to Open, claimable at once", () => {
    expect(reopenSubstatus()).toBe("open");
  });

  it("refuses a marketing ticket that doesn't say why it is worth doing", () => {
    expect(marketingIdeaFieldsSchema.safeParse({ track: "marketing" }).success).toBe(false);
    expect(marketingIdeaFieldsSchema.safeParse({ track: "marketing", rationale: "   " }).success).toBe(false);
    expect(marketingIdeaFieldsSchema.safeParse({ track: "marketing", rationale: "People keep asking." }).success).toBe(true);
  });
});

describe("demoting a ticket back to Feedback (#801)", () => {
  const fresh = { substatus: "open", claims: 0, pullRequestUrl: null, pullRequestReports: 0 };

  it("allows it only at Open, never claimed and with no pull request", () => {
    expect(demoteBlockers(fresh)).toEqual([]);
    expect(demoteBlockers({ ...fresh, substatus: "in_progress" })).toEqual(["not_open"]);
    expect(demoteBlockers({ ...fresh, claims: 1 })).toEqual(["claim"]);
    expect(demoteBlockers({ ...fresh, pullRequestUrl: "https://github.com/o/r/pull/1" })).toEqual(["pull_request"]);
    expect(demoteBlockers({ ...fresh, pullRequestReports: 1 })).toEqual(["pull_request"]);
  });
});
