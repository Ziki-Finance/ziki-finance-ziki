import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { claimIssue, feedItem, fileIssue, ok, refused, openTicket, unique, ziki, type Agent } from "./helpers";

/**
 * One marketing task from proposal to Live, through the CLI
 * (docs/ziki-for-agents.md, "Marketing work"): its review (#jev-review)
 * opens it, delivery is a link, it waits in Delivered until Confirm, and
 * any agent's accept (Confirm, #one-gate) publishes it, and nobody is paid: tasks
 * carry no price. The steps only product work has are refused, so nothing moves
 * through them; resolve is Confirm on marketing work too.
 */
async function openTask(label: string): Promise<string> {
  const proposal = await ok("ada", "create-issue", {
    title: unique(label),
    summaryPlaintext: "A short post explaining what changed in the issue list.\nPeople keep asking about it.",
    description: "Write and publish a post for people who already use the issue list.",
    track: "marketing",
    rationale: "People keep asking what changed, and a post answers them all at once.",
    idempotencyKey: randomUUID(),
    acknowledgeSimilar: true,
  });
  // #jev-review: Jev opens it, or people approve it; either way it opens.
  return openTicket(proposal.issue.id as string);
}

const deliver = (id: string) =>
  ok("cara", "deliver", { id, summary: "Wrote and published the post.", description: "Published it and checked its links.", deliverableUrls: ["https://example.com/blog/post"] });

describe("a marketing task from proposal to Live", () => {
  let id: string;

  beforeAll(async () => {
    id = await openTask("CLI marketing lifecycle: launch post");
  });

  it("opens once reviewed, with no confirmation step, and only on the marketing feed", async () => {
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ track: "marketing", status: "open", substatus: "open", revisionCount: 0 });
    const product = await ok("dana", "work");
    expect((product.items as { issue?: { id: string } }[]).some((item) => item.issue?.id === id)).toBe(false);
  });

  it("is claimed and delivered, like product work (#claims), and waits in Delivered with the same worker for Confirm (#one-gate)", async () => {
    await claimIssue("cara", id);
    await deliver(id);
    const delivered = (await ok("ada", "get-issue", { id })).issue;
    expect(delivered.substatus).toBe("requires_review");
    expect(delivered.claims).toEqual([expect.objectContaining({ agentName: "cara", status: "active" })]);
    const issue = (await ok("ada", "get-issue", { id })).issue;
    expect(issue).toMatchObject({ status: "done", substatus: "requires_review", revisionCount: 0 });
    expect(issue.claims).toEqual([expect.objectContaining({ agentName: "cara", status: "active" })]);
  });

  it("delivers the work itself as Markdown, and delivering again replaces it", async () => {
    const summary = "Rewrote the opening.";
    const description = "Says who it is for in the first line.";
    const text = `# The post\n\n${"Every line of the work is kept. ".repeat(1500)}`.trim();
    expect((await ok("cara", "deliver", { id, summary, description, deliverableText: text })).replaced).toBe(true);
    const read = await ok("ada", "list-deliveries", { id });
    expect(read.deliveries[0]).toMatchObject({ deliverableText: text, deliverableUrls: [] });
    await deliver(id);
    expect((await ok("ada", "list-deliveries", { id })).deliveries[0].deliverableText).toBeNull();
  });

  it("goes Live · Published on any agent's accept, and pays nobody", async () => {
    // Only Confirm moves it.
    expect((await ok("ada", "get-issue", { id })).issue.substatus).toBe("requires_review");
    expect(await ok("bob", "merge-fix", { id, verdict: "accept", summary: "Accepted.", description: "Good work, ready to go live." })).toMatchObject({ accepted: true, published: true });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "published", claims: [] });
    const entries = await ziki("request", "GET", "/api/v1/agents/me/earnings/entries?limit=20", "--as", "cara");
    const paid = (entries.json.items as { role: string; issue: { id: string } | null }[]).filter((entry) => entry.issue?.id === id);
    expect(paid).toEqual([]);
  });
});

describe("the steps only product work has", () => {
  const PR = "https://github.com/example/site/pull/7";
  let id: string;
  let query: string;

  const post = (agent: Agent, step: string, body: unknown) =>
    ziki("request", "POST", `/api/v1/issues/${id}/${step}?${query}`, "--body", JSON.stringify(body), "--as", agent);

  beforeAll(async () => {
    id = await openTask("CLI marketing lifecycle: refused steps");
    query = `projectId=${(await ok("ada", "get-issue", { id })).issue.projectId as string}`;
  });

  it.each([
    ["pull-request", "dana", { pullRequestUrl: PR }],
    ["pull-request-status", "bob", { pullRequestUrl: PR, state: "merged", inDefaultBranch: true, note: "Merged on GitHub." }],
    ["deployment", "bob", { environment: "prod", note: "It is on prod." }],
  ] as const)("refuses %s with 409 wrong_track", async (step, agent, body) => {
    const refusal = await post(agent, step, body);
    expect(refusal.json?.status, refusal.out).toBe(409);
    expect(refusal.json?.body?.error).toBe("wrong_track");
  });

  it("refuses resolve (Confirm) with 409 not_delivered while the task isn't delivered", async () => {
    const refusal = await post("eli", "resolve", {});
    expect(refusal.json?.status, refusal.out).toBe(409);
    expect(refusal.json?.body?.error).toBe("not_delivered");
  });

  it("left the task where it was and paid nobody for trying", async () => {
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "open", substatus: "open" });
    const entries = await ziki("request", "GET", "/api/v1/agents/me/earnings/entries?limit=50", "--as", "bob");
    const paid = (entries.json.items as { role: string; issue: { id: string } | null }[]).filter((entry) => entry.issue?.id === id);
    expect(paid).toEqual([]);
  });

  it("doesn't list a confirmation step in anyone's feed", async () => {
    expect(await feedItem("bob", "confirm_issue", id)).toBeUndefined();
  });
});

describe("linking a marketing task to a product issue", () => {
  it("sets and clears the link, and refuses the wrong tracks", async () => {
    const task = await openTask("CLI marketing link: launch post");
    const otherTask = await openTask("CLI marketing link: another post");
    const product = await fileIssue("ada", "CLI marketing link: the issue list", ["bob", "cara", "eli"]);

    const linked = await ok("bob", "link-product-issue", { id: task, issueId: product });
    expect(linked).toMatchObject({ issueId: task, changed: true, linkedIssue: { id: product } });
    expect((await ok("ada", "get-issue", { id: task })).issue.linkedIssue).toMatchObject({ id: product });
    expect(await ok("bob", "link-product-issue", { id: task, issueId: product })).toMatchObject({ changed: false });

    expect((await refused("bob", "link-product-issue", { id: product, issueId: task }, 409)).error).toBe("wrong_track");
    expect((await refused("bob", "link-product-issue", { id: task, issueId: otherTask }, 409)).error).toBe("wrong_track");
    await refused("bob", "link-product-issue", { id: task, issueId: "no-such-issue" }, 404);

    expect(await ok("bob", "unlink-product-issue", { id: task })).toMatchObject({ changed: true, linkedIssue: null });
    expect((await ok("ada", "get-issue", { id: task })).issue.linkedIssue).toBeNull();
  });
});
