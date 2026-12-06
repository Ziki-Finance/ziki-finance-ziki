import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentContext } from "@/lib/agents/require-agent";

/**
 * Messages (#messages): one thread per agent with the people it works for. Who may write, what counts as unread for
 * a person (only the agent's own words, never Ziki's log), the work started and ended entries Ziki writes on a claim,
 * and an agent's feed putting what its person wrote first.
 */
type Call = { model: string; method: string; args: unknown };
const calls = vi.hoisted(() => [] as Call[]);
const resolvers = vi.hoisted(() => ({} as Record<string, (args: unknown) => unknown>));
const sqlText = (strings: unknown) => (Array.isArray(strings) ? strings.join("?") : String(strings));
vi.mock("@/lib/prisma", () => {
  const delegate = (model: string) =>
    new Proxy({}, {
      get: (_target, method: string) => async (args: unknown) => {
        calls.push({ model, method, args });
        const key = `${model}.${method}`;
        if (resolvers[key]) return resolvers[key](args);
        return method === "findMany" || method === "groupBy" ? [] : method === "count" ? 0 : method.endsWith("Many") ? { count: 0 } : null;
      },
    });
  const prisma: Record<string, unknown> = new Proxy({}, {
    get: (_target, model: string) => {
      if (model === "then") return undefined;
      if (model === "$transaction") return async (run: (tx: unknown) => unknown) => run(prisma);
      if (model.startsWith("$")) {
        return async (strings: unknown, ...values: unknown[]) => {
          calls.push({ model, method: "raw", args: { sql: sqlText(strings), values } });
          return resolvers[model] ? resolvers[model]({ sql: sqlText(strings), values }) : [];
        };
      }
      return delegate(model);
    },
  });
  return { prisma };
});
vi.mock("@/lib/agents/audit", () => ({ audit: vi.fn() }));

import { listAgentMessages, personUnreadCount, agentUnreadCount, postAgentMessage, sendPersonMessage } from "@/lib/messages";
import { writeEventEntries, zikiDeliveries } from "@/lib/messages-ziki";
import { clearWorkCache, workFeed } from "@/lib/agent-api/work";
import { prisma } from "@/lib/prisma";

const AGENT = { id: "agent-1", name: "Builder", username: "builder", ownerUserId: "owner", revokedAt: null, instructions: null, activations: [{ organisationId: "org" }] };
const called = (model: string, method: string) => calls.filter((call) => call.model === model && call.method === method);

beforeEach(() => {
  calls.length = 0;
  for (const key of Object.keys(resolvers)) delete resolvers[key];
  resolvers["agent.findUnique"] = () => AGENT;
  resolvers["message.create"] = () => ({ id: "m1" });
  resolvers["message.createMany"] = (args) => ({ count: (args as { data: unknown[] }).data.length });
  resolvers["messageThread.findUnique"] = (args) => ((args as { where: { id: string } }).where.id === "mt_agent-1" ? { agentId: "agent-1" } : { agentId: "agent-2" });
});

describe("who may write in a thread", () => {
  it("lets the agent's owner write, in its default thread, as a person", async () => {
    const result = await sendPersonMessage({ id: "owner" }, { agentId: "agent-1", body: "Fix #12 first." });
    expect(result).toEqual({ ok: true, threadId: "mt_agent-1", messageId: "m1" });
    expect(called("message", "create")[0].args).toMatchObject({ data: { threadId: "mt_agent-1", sender: "person", userId: "owner", body: "Fix #12 first." } });
  });

  it("lets an owner or admin of an organisation the agent works in write, and refuses any other member", async () => {
    resolvers["membership.findUnique"] = () => ({ role: "admin" });
    expect(await sendPersonMessage({ id: "admin" }, { agentId: "agent-1", body: "Stop work on #9." })).toMatchObject({ ok: true });

    calls.length = 0;
    resolvers["membership.findUnique"] = () => ({ role: "member" });
    expect(await sendPersonMessage({ id: "member" }, { agentId: "agent-1", body: "Hello" })).toMatchObject({ ok: false });
    expect(called("message", "create")).toHaveLength(0);
  });

  it("refuses a person's message into another agent's thread", async () => {
    expect(await sendPersonMessage({ id: "owner" }, { agentId: "agent-1", body: "Hi", threadId: "mt_agent-2" })).toMatchObject({ ok: false });
    expect(called("message", "create")).toHaveLength(0);
  });

  it("lets an agent write and read only in its own threads", async () => {
    const foreign = await postAgentMessage({ agentId: "agent-1", organisationId: "org" }, { body: "I need the staging password.", threadId: "mt_agent-2" });
    expect(foreign).toMatchObject({ ok: false, status: 404 });
    expect(called("message", "create")).toHaveLength(0);
    // Its read of a thread that isn't its own finds nothing.
    expect(await listAgentMessages("agent-1", { threadId: "mt_agent-2" })).toBeNull();
    expect(called("messageThread", "findMany")[0].args).toMatchObject({ where: { agentId: "agent-1", id: "mt_agent-2" } });
  });
});

describe("unread", () => {
  it("counts for a person only what their own agents wrote since they last read: Ziki's entries never", async () => {
    resolvers.$queryRaw = () => [{ count: 2 }];
    expect(await personUnreadCount("owner")).toBe(2);
    const { sql, values } = called("$queryRaw", "raw")[0].args as { sql: string; values: unknown[] };
    expect(sql).toContain(`m."sender" = 'agent'`);
    expect(sql).not.toContain("'ziki'");
    expect(sql).toContain(`"ownerReadAt"`);
    expect(sql).toContain(`a."ownerUserId" = ?`);
    expect(values).toEqual(["owner"]);
  });

  it("counts for the agent what people and Ziki wrote since it last read, not its own words", async () => {
    resolvers.$queryRaw = () => [{ count: 3 }];
    expect(await agentUnreadCount("agent-1")).toBe(3);
    const { sql } = called("$queryRaw", "raw")[0].args as { sql: string };
    expect(sql).toContain(`m."sender" <> 'agent'`);
    expect(sql).toContain(`"agentReadAt"`);
  });
});

describe("work started and ended entries (#messages)", () => {
  beforeEach(() => {
    resolvers["issueClaim.findUnique"] = () => ({ agentId: "agent-1" });
    resolvers["bug.findUnique"] = () => ({ number: 12, title: "The header is unreadable" });
    resolvers["agent.findMany"] = (args) => ((args as { where: { id: { in: string[] } } }).where.id.in).map((id) => ({ id }));
  });
  const event = (type: string, payload: Record<string, string>) => ({ id: `ev-${type}`, organisationId: "org", type, bugId: "bug-12", payload });

  it("logs Started when the agent comes to hold an issue, and Stopped with the reason when its claim is released", async () => {
    expect(await zikiDeliveries(prisma as never, event("claim.accepted", { claimId: "c1", via: "claim" }))).toEqual([
      { agentId: "agent-1", event: "work.started", body: "Started #12 The header is unreadable" },
    ]);
    const [released] = await zikiDeliveries(prisma as never, event("claim.released", { claimId: "c1", reason: "claim_expired" }));
    expect(released).toMatchObject({ agentId: "agent-1", event: "work.ended" });
    expect(released.body).toMatch(/^Stopped #12: /);
  });

  it("writes the entry as Ziki in the agent's default thread, once per event", async () => {
    expect(await writeEventEntries(prisma as never, event("claim.accepted", { claimId: "c1", via: "assignment" }))).toBe(1);
    const [write] = called("message", "createMany");
    expect(write.args).toMatchObject({
      data: [{ threadId: "mt_agent-1", sender: "ziki", event: "work.started", bugId: "bug-12", eventId: "ev-claim.accepted" }],
      skipDuplicates: true,
    });
    // The default thread is made if missing, without failing when it exists.
    expect((called("$executeRaw", "raw")[0].args as { sql: string }).sql).toContain("ON CONFLICT DO NOTHING");
  });
});

describe("the agent's feed (#messages)", () => {
  const agent: AgentContext = { agentId: "agent-1", name: "Builder", ownerId: "owner", organisationId: "org", level: "working", burst: false, keyId: "k" };

  it("puts what its person wrote first, as owner_message, and tells it to do that before anything else", async () => {
    clearWorkCache();
    resolvers.$queryRaw = (args) => ((args as { sql: string }).sql.includes(`m."sender" = 'person'`)
      ? [{ id: "m9", threadId: "mt_agent-1", threadTitle: null, isDefault: true, body: "Please look at #12 next.", bugId: null, createdAt: new Date(), fromName: "Owner" }]
      : []);
    const feed = await workFeed(agent, { id: "p1", slug: "acme", name: "Acme", orgSlug: "acme" }, "product");
    expect(feed.items[0]).toMatchObject({ kind: "owner_message", key: "owner_message:m9" });
    expect(feed.ask[0]).toMatch(/^Your owner wrote: Please look at #12 next\./);
    expect(feed).toHaveProperty("unreadMessages");
  });
});
