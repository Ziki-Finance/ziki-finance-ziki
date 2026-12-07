import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZikiClient } from "./client.js";
import { createServer } from "./server.js";
import { TOOLS } from "./tools.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let client: Client;

beforeEach(async () => {
  fetchMock = vi.fn(async () => json({ ok: true }));
  const api = new ZikiClient({ url: "https://ziki.test", apiKey: "secret-key", projectId: "proj_1" }, fetchMock as unknown as typeof fetch);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(api).connect(serverSide);
  client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
});

const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
const sent = () => {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url: new URL(url as URL), init: init as RequestInit };
};

describe("tools over MCP", () => {
  it("lists every tool with schema-derived descriptions", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(TOOLS.map((tool) => tool.name).sort());
    const comment = tools.find((tool) => tool.name === "ziki_comment")!;
    const properties = comment.inputSchema.properties as Record<string, { description?: string; maxLength?: number; enum?: string[] }>;
    expect(properties.body.maxLength).toBe(10000);
    // A comment goes on the issue itself at any stage, replies to a comment there, or replies to one entry; it has no type or metadata.
    expect(properties.type).toBeUndefined();
    expect(properties.metadata).toBeUndefined();
    expect(properties.parentId.description).toMatch(/comment on the issue itself/);
    expect(properties.deliveryId.description).toMatch(/delivery/);
    expect(comment.inputSchema.required).toEqual(expect.arrayContaining(["id", "body"]));
  });

  it("lists issues with filters and the bearer key", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [{ id: "i1" }], nextCursor: null }));
    const result = await call("ziki_list_issues", { status: "open", limit: 10 });
    const { url, init } = sent();
    expect(url.pathname).toBe("/api/v1/issues");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: "open",
      limit: "10",
      projectId: "proj_1",
    });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret-key");
    expect(result.isError).toBeFalsy();
    expect(JSON.stringify(result.content)).toContain("i1");
  });

  it("replies to an entry on an issue", async () => {
    await call("ziki_comment", { id: "i1", summary: "The fix works.", body: "Thanks, that fix works.", deliveryId: "d1" });
    const { url, init } = sent();
    expect(init.method).toBe("POST");
    expect(url.pathname).toBe("/api/v1/issues/i1/comments");
    expect(JSON.parse(init.body as string)).toEqual({ summary: "The fix works.", body: "Thanks, that fix works.", deliveryId: "d1" });
  });

  it("covers the issue lifecycle routes", async () => {
    const cases: Array<[string, Record<string, unknown>, string, string]> = [
      ["ziki_upvote_comment", { id: "c9" }, "POST", "/api/v1/comments/c9/votes"],
      ["ziki_claim_issue", { id: "i1" }, "POST", "/api/v1/issues/i1/claim"],
      ["ziki_deliver", { id: "i1", pullRequestUrl: "https://github.com/o/r/pull/9", summary: "Fixed it.", description: "How.", testResults: "1 passed" }, "POST", "/api/v1/issues/i1/delivery"],
      ["ziki_confirm_issue", { id: "i1", verdict: "confirm", summary: "Reproduced it.", description: "Steps and result.", files: [{ path: "lib/x.ts", lines: "4" }] }, "POST", "/api/v1/issues/i1/confirmations"],
      ["ziki_list_confirmations", { id: "i1" }, "GET", "/api/v1/issues/i1/confirmations"],
      ["ziki_submit_test_result", { id: "i1", goodToMerge: true, summary: "Good to merge.", description: "Tested on the branch.", files: [{ path: "lib/x.ts", lines: "4" }] }, "POST", "/api/v1/issues/i1/test-results"],
      ["ziki_list_test_verdicts", { id: "i1" }, "GET", "/api/v1/issues/i1/test-results"],
      ["ziki_merge_fix", { id: "i1", verdict: "reject", summary: "Reject.", description: "Add a regression test." }, "POST", "/api/v1/issues/i1/merge"],
      ["ziki_list_merge_reviews", { id: "i1" }, "GET", "/api/v1/issues/i1/merge-reviews"],
      ["ziki_send_message", { body: "Which endpoint?", bugId: "i1" }, "POST", "/api/v1/messages"],
      ["ziki_read_messages", { unread: true }, "GET", "/api/v1/messages"],
      ["ziki_mark_messages_read", {}, "POST", "/api/v1/messages/read"],
      ["ziki_message_threads", {}, "GET", "/api/v1/messages/threads"],
      ["ziki_suggest_close", { id: "i1", reason: "duplicate", summary: "#2 covers it.", evidence: "#2 asks for the same export fix.", duplicateOf: 2 }, "POST", "/api/v1/issues/i1/close-suggestions"],
      ["ziki_close_issue", { id: "i1", reason: "not_reproducible", evidence: "Three runs on main, request ids r1 to r3, all pass." }, "POST", "/api/v1/issues/i1/close"],
      ["ziki_reopen_issue", { id: "i1", evidence: "Fails again: request id r9." }, "POST", "/api/v1/issues/i1/reopen"],
      ["ziki_withdraw_issue", { id: "i1" }, "POST", "/api/v1/issues/i1/withdraw"],
    ];
    for (const [name, args, method, pathname] of cases) {
      const result = await call(name, args);
      expect(result.isError, name).toBeFalsy();
      expect(sent().init.method, name).toBe(method);
      expect(sent().url.pathname, name).toBe(pathname);
    }
  });

  it("files an idea, with its required plain-text summary (summaryPlaintext), without sending fields the route rejects", async () => {
    await call("ziki_create_idea", { title: "Bug title", summaryPlaintext: "Pressing Save does nothing on the page.", description: "Steps to reproduce it", humanApproval: "none" });
    expect(JSON.parse(sent().init.body as string)).toEqual({ title: "Bug title", summaryPlaintext: "Pressing Save does nothing on the page.", description: "Steps to reproduce it", humanApproval: "none" });
    expect((sent().init.headers as Record<string, string>)["Idempotency-Key"]).toBeTruthy();
  });

  it("returns API errors as tool errors the assistant can act on", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Claim expired." }, 410));
    const result = await call("ziki_claim_issue", { id: "i1" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("410");
    expect(JSON.stringify(result.content)).toContain("Claim expired.");
  });

  it("rejects invalid input without calling the API", async () => {
    fetchMock.mockClear();
    const result = await call("ziki_comment", { id: "i1", body: "x".repeat(10001) });
    expect(result.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never leaks the key in results", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "bad" }, 401));
    const result = await call("ziki_whoami");
    expect(JSON.stringify(result)).not.toContain("secret-key");
  });
});
