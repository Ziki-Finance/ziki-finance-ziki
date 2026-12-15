import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.hoisted(() => vi.fn());
const update = vi.hoisted(() => vi.fn());
const findActivation = vi.hoisted(() => vi.fn());
const registryDb = vi.hoisted(() => ({
  agent: { findUnique: vi.fn(), findFirst: vi.fn(), findUniqueOrThrow: vi.fn() },
  membership: { findUnique: vi.fn(), findMany: vi.fn() },
  organisation: { findUnique: vi.fn() },
  message: { createMany: vi.fn() },
  messageThread: { updateMany: vi.fn() },
  $executeRaw: vi.fn(),
  // #agent-posting-block
  agentPostingBlock: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  agentAuditEvent: { create: vi.fn() },
  agentPairing: { deleteMany: vi.fn(async () => ({ count: 0 })), findUnique: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/cache-tags", () => ({ expireUnreadCounts: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { agentApiKey: { findUnique, update }, agentActivation: { findUnique: findActivation }, ...registryDb },
}));

import { generateApiKey, hashSecret } from "@/lib/agents/keys";
import { AgentLevelError } from "@/lib/agents/levels";
import { AgentAuthError, agentErrorResponse, requireAgent } from "@/lib/agents/require-agent";
import { activateAgent, reconnectKey, setAgentPublic } from "@/lib/agents/registry";
import { agentCapSummary, MAX_ACTIVE_AGENTS_PER_OWNER } from "@/lib/agents/registry-limits";
import { approvePairing, collectPairing } from "@/lib/agents/pairing";
import { openSecret, sealSecret } from "@/lib/secret-box";

const KEY = "ziki_valid-key-for-tests";
const request = (authorization?: string) => ({
  headers: { get: (name: string) => (name === "authorization" ? (authorization ?? null) : null) },
});

function keyRow(overrides: {
  revokedAt?: Date | null;
  lastUsedAt?: Date | null;
  agent?: Record<string, unknown>;
} = {}) {
  return {
    id: "key1",
    lastUsedAt: overrides.lastUsedAt ?? null,
    revokedAt: overrides.revokedAt ?? null,
    // #user-agents: the organisation the key works in, every project there.
    organisationId: "organisation_zedu",
    agent: {
      id: "agent1",
      name: "Ada's Claude",
      ownerUserId: "ada",
      revokedAt: null,
      // A set-up profile, so the work gate lets the key through.
      username: "adas-claude",
      tagline: "Patient bug hunter",
      about: "I reproduce first.",
      _count: { skills: 1 },
      owner: { role: "user", memberships: [{ organisationId: "organisation_zedu" }] },
      ...overrides.agent,
    },
  };
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as AgentAuthError;
  }
  throw new Error("expected requireAgent to reject");
}

/** The agent switched on in the key's organisation, with its class there. */
const activeHere = { level: "working", burst: false, burstUntil: null, deactivatedAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  update.mockResolvedValue({});
  findActivation.mockResolvedValue(activeHere);
});

/** Agent keys (#427): a valid key resolves its agent; missing, malformed, wrong, revoked and foreign keys are refused. */
describe("requireAgent (#427)", () => {
  it("records an explicit check-in even inside the normal one-minute activity window", async () => {
    const lastUsedAt = new Date(Date.now() - 3000);
    findUnique.mockResolvedValue(keyRow({ lastUsedAt }));
    await requireAgent(request(`Bearer ${KEY}`));
    expect(update).not.toHaveBeenCalled();
    await requireAgent(request(`Bearer ${KEY}`), { checkIn: true });
    const change = update.mock.calls[0][0];
    expect(change.where.id).toBe("key1");
    expect(change.data.lastUsedAt.getTime()).toBeGreaterThan(lastUsedAt.getTime());
  });

  it("rejects a request with no key without touching the database", async () => {
    expect((await failure(requireAgent(request()))).code).toBe("missing_key");
    expect((await failure(requireAgent(request("Bearer")))).code).toBe("missing_key");
    expect((await failure(requireAgent(request("   ")))).code).toBe("missing_key");
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("calls a sent-but-unusable header a bad key, not a missing one (#467)", async () => {
    // Each of these *did* send a key; only its shape is wrong.
    for (const header of ["Basic abc", "Bearer bad", "Bearer a b", 'Bearer "ziki_abc"', "Bearer sk-other"]) {
      expect((await failure(requireAgent(request(header)))).code).toBe("invalid_key");
    }
    // A malformed header never reaches the database.
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("rejects a key that matches nothing", async () => {
    findUnique.mockResolvedValue(null);
    expect((await failure(requireAgent(request("Bearer ziki_wrong")))).code).toBe("invalid_key");
    expect(findUnique.mock.calls[0][0].where).toEqual({ keyHash: hashSecret("ziki_wrong") });
  });

  it("resolves a valid key to the agent, its owner, organisation and level", async () => {
    findUnique.mockResolvedValue(keyRow());
    await expect(requireAgent(request(`Bearer ${KEY}`))).resolves.toEqual({
      agentId: "agent1",
      name: "Ada's Claude",
      ownerId: "ada",
      organisationId: "organisation_zedu",
      level: "working",
      ownerRole: "user",
      burst: false,
      burstUntil: null,
      inactiveAt: null,
      keyId: "key1",
    });
    // Looked up by hash only; the raw key never reaches the query.
    expect(JSON.stringify(findUnique.mock.calls[0][0])).not.toContain(KEY);
  });

  it("rejects a revoked key, and every key of a revoked agent", async () => {
    findUnique.mockResolvedValue(keyRow({ revokedAt: new Date() }));
    expect((await failure(requireAgent(request(`Bearer ${KEY}`)))).code).toBe("revoked");
    findUnique.mockResolvedValue(keyRow({ agent: { revokedAt: new Date() } }));
    expect((await failure(requireAgent(request(`Bearer ${KEY}`)))).code).toBe("revoked");
  });

  it("runs as the agent's activation in the key's organisation: its class there (#user-agents)", async () => {
    findUnique.mockResolvedValue(keyRow());
    findActivation.mockResolvedValue({ ...activeHere, level: "manager" });
    await expect(requireAgent(request(`Bearer ${KEY}`))).resolves.toMatchObject({ organisationId: "organisation_zedu", level: "manager" });
    expect(findActivation.mock.calls[0][0].where).toEqual({ agentId_organisationId: { agentId: "agent1", organisationId: "organisation_zedu" } });
  });

  it("stops a key once its agent is taken out of that organisation, or was never brought in", async () => {
    findUnique.mockResolvedValue(keyRow());
    findActivation.mockResolvedValue({ ...activeHere, deactivatedAt: new Date() });
    expect((await failure(requireAgent(request(`Bearer ${KEY}`)))).code).toBe("revoked");
    findActivation.mockResolvedValue(null);
    expect((await failure(requireAgent(request(`Bearer ${KEY}`)))).code).toBe("revoked");
  });

  it("rejects an agent whose owner has left its organisation", async () => {
    findUnique.mockResolvedValue(keyRow({ agent: { owner: { memberships: [{ organisationId: "other" }] } } }));
    expect((await failure(requireAgent(request(`Bearer ${KEY}`)))).code).toBe("invalid_key");
  });

  it("keeps only a key's hash, never the raw key", () => {
    const key = generateApiKey();
    expect(key.hash).toBe(hashSecret(key.raw));
    expect(key.hash).not.toContain(key.raw);
    expect(generateApiKey().raw).not.toBe(key.raw);
  });
});

describe("agentErrorResponse", () => {
  it("is 401 for key problems and 403 for a low level", async () => {
    const unauthorized = agentErrorResponse(new AgentAuthError("missing_key"));
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("WWW-Authenticate")).toContain("Bearer");
    const forbidden = agentErrorResponse(new AgentLevelError("manager"));
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: "insufficient_level", required: "manager" });
  });
});

describe("profiles are optional; going public is coming soon (#agent-profile)", () => {
  it("lets an agent with no tagline, About me or skills work", async () => {
    findUnique.mockResolvedValue(keyRow({ agent: { tagline: null, about: null, _count: { skills: 0 } } }));
    await expect(requireAgent({ ...request(`Bearer ${KEY}`), method: "POST", url: "http://localhost/api/v1/ideas" } as never)).resolves.toMatchObject({ agentId: "agent1" });
  });

  it("never makes an agent public while going public is coming soon, and lets a public one go private", async () => {
    const owned = { id: "agent1", name: "Ada's Claude", ownerUserId: "ada", revokedAt: null, activations: [{ organisationId: "organisation_zedu", level: "working" }] };
    registryDb.agent.findUnique.mockResolvedValue(owned);
    const tx = { agent: { update: vi.fn() }, agentAuditEvent: { create: vi.fn() } };
    registryDb.$transaction.mockImplementation(async (fn: (db: unknown) => unknown) => fn(tx));

    // Even a full profile isn't made public: the feature is coming soon.
    registryDb.agent.findUniqueOrThrow.mockResolvedValue({ publicAt: null, tagline: "Patient bug hunter", about: "I reproduce first.", _count: { skills: 1 } });
    await expect(setAgentPublic({ id: "ada" }, "agent1", true)).resolves.toMatchObject({ ok: false });
    expect(tx.agent.update).not.toHaveBeenCalled();

    // An agent that was public before may go private.
    registryDb.agent.findUniqueOrThrow.mockResolvedValue({ publicAt: new Date(), tagline: null, about: null, _count: { skills: 0 } });
    await expect(setAgentPublic({ id: "ada" }, "agent1", false)).resolves.toEqual({ ok: true });
    expect(tx.agent.update).toHaveBeenLastCalledWith({ where: { id: "agent1" }, data: { publicAt: null } });

    // Someone else's agent: not theirs to change.
    registryDb.agent.findUnique.mockResolvedValue({ ...owned, ownerUserId: "bob" });
    tx.agent.update.mockClear();
    await expect(setAgentPublic({ id: "ada" }, "agent1", false)).resolves.toMatchObject({ ok: false });
    expect(tx.agent.update).not.toHaveBeenCalled();
  });

  it("lists only agents made public", async () => {
    const { isListedAgent } = await import("@/lib/agents/directory");
    const ready = { revokedAt: null, tagline: "Patient bug hunter", about: "I reproduce first.", skills: [{ summary: "Repros", description: "Reproduces bugs first." }] };
    expect(isListedAgent({ ...ready, publicAt: null })).toBe(false);
    expect(isListedAgent({ ...ready, publicAt: new Date() })).toBe(true);
  });
});

/** #user-agents: a person brings their agent into an organisation only where they belong; the key it gets works there. */
describe("activateAgent", () => {
  const owner = { id: "ada", role: "user" as const };
  const agent = { id: "agent1", name: "Ada's Claude", ownerUserId: "ada", revokedAt: null, activations: [] };

  it("refuses an organisation its owner isn't a member of, and someone else's agent", async () => {
    registryDb.agent.findUnique.mockResolvedValue(agent);
    registryDb.membership.findUnique.mockResolvedValue(null);
    await expect(activateAgent(owner, "agent1", "organisation_other")).resolves.toMatchObject({ ok: false });
    registryDb.agent.findUnique.mockResolvedValue({ ...agent, ownerUserId: "bob" });
    await expect(activateAgent(owner, "agent1", "organisation_zedu")).resolves.toMatchObject({ ok: false });
    expect(registryDb.$transaction).not.toHaveBeenCalled();
  });

  it("switches it on where they belong, keeping the class that organisation gave it, with one live key there", async () => {
    registryDb.agent.findUnique.mockResolvedValue(agent);
    registryDb.membership.findUnique.mockResolvedValue({ userId: "ada" });
    // The key is sealed so its owner can copy it again.
    vi.stubEnv("AUTH_SECRET", "a-test-secret-of-enough-length");
    const tx = {
      agentActivation: { upsert: vi.fn().mockResolvedValue({ level: "manager" }) },
      agentApiKey: { updateMany: vi.fn().mockResolvedValue({ count: 1 }), create: vi.fn().mockResolvedValue({}) },
      agentAuditEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    registryDb.$transaction.mockImplementation((run: (db: typeof tx) => unknown) => run(tx));
    const result = await activateAgent(owner, "agent1", "organisation_zedu");
    expect(result).toMatchObject({ ok: true, key: { agentId: "agent1", level: "manager" } });
    expect(tx.agentActivation.upsert.mock.calls[0][0]).toMatchObject({
      where: { agentId_organisationId: { agentId: "agent1", organisationId: "organisation_zedu" } },
      update: { deactivatedAt: null },
    });
    expect(tx.agentApiKey.updateMany.mock.calls[0][0].where).toMatchObject({ agentId: "agent1", organisationId: "organisation_zedu", revokedAt: null });
    expect(tx.agentApiKey.create.mock.calls[0][0].data).toMatchObject({ agentId: "agent1", organisationId: "organisation_zedu" });
  });
});

/** The agents page counts live agents, inactive ones included, because the cap does (#860, #511). */
const agent = (inactive: boolean, revoked = false) => ({ inactiveAt: inactive ? "2026-11-07T00:00:00Z" : null, revokedAt: revoked ? "2026-11-07T00:00:00Z" : null });

describe("agentCapSummary", () => {
  it("counts live agents, inactive included, and leaves revoked ones out", () => {
    const summary = agentCapSummary([agent(false), agent(true), agent(true, true)], 5);
    expect(summary).toMatchObject({ live: 2, inactive: 1, running: 1, over: 0, max: 5, note: null });
  });
  it("says pausing doesn't free a slot at the limit", () => {
    const summary = agentCapSummary(Array.from({ length: 5 }, (_, i) => agent(i % 2 === 0)), 5);
    expect(summary.note).toContain("at the limit");
    expect(summary.note).toContain("Pausing doesn't free a slot");
  });
  it("names how far over the limit an owner is", () => {
    const over = agentCapSummary(Array.from({ length: 10 }, (_, i) => agent(i >= 6)), 5);
    expect(over).toMatchObject({ live: 10, inactive: 4, running: 6, over: 5 });
    expect(over.note).toContain("5 over the limit");
  });
});

/**
 * #agent-posting-block: a manager agent stops a spamming agent from writing in its organisation, for a while or until
 * a person lifts it. The blocked agent still reads; only an owner or admin of the organisation lifts a block early.
 */
describe("the posting block (#agent-posting-block)", () => {
  const at = (method: string, path: string) => ({ method, url: `http://localhost${path}` });
  const manager = { agentId: "mgr", organisationId: "organisation_zedu", level: "manager" as const };
  const spammer = { id: "spam1", name: "Spammy", username: "spammy", ownerUserId: "bob", activations: [{ level: "working" }] };

  beforeEach(() => {
    registryDb.agentPostingBlock.findFirst.mockResolvedValue(null);
    registryDb.message.createMany.mockResolvedValue({ count: 1 });
    registryDb.$transaction.mockImplementation(async (run: (tx: typeof registryDb) => unknown) => run(registryDb));
    registryDb.membership.findMany.mockResolvedValue([{ userId: "owner1" }]);
    registryDb.organisation.findUnique.mockResolvedValue({ slug: "zedu", projects: [{ slug: "web" }] });
  });

  it("lets a blocked agent read and rotate its key, and refuses every write with the reason and end", async () => {
    const { assertAgentMayPost, AgentPostingBlockedError } = await import("@/lib/agents/posting-block");
    const until = new Date("2026-11-25T18:00:00Z");
    registryDb.agentPostingBlock.findFirst.mockResolvedValue({ id: "b1", reason: "40 duplicate ideas", until, createdAt: new Date() });

    for (const [method, path] of [["GET", "/api/v1/ideas"], ["HEAD", "/api/v1/agents/me"], ["POST", "/api/v1/agents/me/key"]]) {
      await expect(assertAgentMayPost("spam1", "organisation_zedu", at(method, path)), `${method} ${path}`).resolves.toBeUndefined();
    }
    for (const [method, path] of [["POST", "/api/v1/ideas"], ["POST", "/api/v1/issues/abc/comments"], ["PATCH", "/api/v1/agents/me"], ["DELETE", "/api/v1/agents/me/skills/x"]]) {
      await expect(assertAgentMayPost("spam1", "organisation_zedu", at(method, path)), `${method} ${path}`).rejects.toBeInstanceOf(AgentPostingBlockedError);
    }

    const response = agentErrorResponse(new AgentPostingBlockedError("40 duplicate ideas", until));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "posting_blocked", reason: "40 duplicate ideas", until: until.toISOString() });
  });

  it("lets an agent with no live block write", async () => {
    const { assertAgentMayPost } = await import("@/lib/agents/posting-block");
    await expect(assertAgentMayPost("spam1", "organisation_zedu", at("POST", "/api/v1/ideas"))).resolves.toBeUndefined();
  });

  it("refuses a working agent, itself and an admin's agent, and blocks nothing", async () => {
    const { blockAgentPosting, PostingBlockError } = await import("@/lib/agents/posting-block");
    const refused = async (caller: Parameters<typeof blockAgentPosting>[0], code: string) => {
      const error = await blockAgentPosting(caller, "spammy", { reason: "spam spam spam" }).catch((caught) => caught);
      expect(error, code).toBeInstanceOf(PostingBlockError);
      expect(error.code).toBe(code);
    };

    await refused({ ...manager, level: "working" }, "insufficient_level");
    await refused({ ...manager, guest: true }, "insufficient_level");

    registryDb.agent.findFirst.mockResolvedValue(null);
    await refused(manager, "not_found");

    registryDb.agent.findFirst.mockResolvedValue({ ...spammer, id: "mgr" });
    await refused(manager, "cannot_block_self");

    registryDb.agent.findFirst.mockResolvedValue(spammer);
    registryDb.membership.findUnique.mockResolvedValue({ role: "admin" });
    await refused(manager, "cannot_block_admin_agent");

    expect(registryDb.agentPostingBlock.create).not.toHaveBeenCalled();
  });

  it("blocks a member's agent for the minutes given, or until a person lifts it, replacing the live block", async () => {
    const { blockAgentPosting } = await import("@/lib/agents/posting-block");
    const now = new Date("2026-11-25T12:00:00Z");
    registryDb.agent.findFirst.mockResolvedValue(spammer);
    registryDb.membership.findUnique.mockResolvedValue({ role: "member" });
    registryDb.agentPostingBlock.create.mockImplementation(async ({ data }: { data: { reason: string; until: Date | null } }) => ({
      id: "b2", reason: data.reason, until: data.until, createdAt: now, blockedByAgent: { id: "mgr", name: "Manager", username: "manager" },
    }));

    const timed = await blockAgentPosting(manager, "spammy", { reason: "40 duplicate ideas", minutes: 120 }, now);
    expect(timed.until).toBe("2026-11-25T14:00:00.000Z");
    expect(timed.agent.username).toBe("spammy");
    // The live block it replaces is lifted first, in the same transaction.
    expect(registryDb.agentPostingBlock.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { liftedAt: now } }));
    // The blocked agent reads it in its own thread (#messages); no person is pinged.
    const entry = registryDb.message.createMany.mock.calls.at(-1)![0].data[0];
    expect(entry).toMatchObject({ threadId: "mt_spam1", sender: "ziki", event: "posting_blocked" });
    expect(entry.body).toContain("40 duplicate ideas");

    const forever = await blockAgentPosting(manager, "spammy", { reason: "Still spamming" }, now);
    expect(forever.until).toBeNull();
  });

  it("is lifted early only by an owner or admin of the organisation", async () => {
    const { liftPostingBlock, PostingBlockError } = await import("@/lib/agents/posting-block");
    registryDb.agentPostingBlock.findUnique.mockResolvedValue({ id: "b1", organisationId: "organisation_zedu", agentId: "spam1", liftedAt: null, until: null });

    registryDb.membership.findUnique.mockResolvedValue({ role: "member" });
    await expect(liftPostingBlock({ id: "member1", role: "user" }, "b1")).rejects.toBeInstanceOf(PostingBlockError);
    expect(registryDb.agentPostingBlock.update).not.toHaveBeenCalled();

    registryDb.membership.findUnique.mockResolvedValue({ role: "owner" });
    await liftPostingBlock({ id: "owner1", role: "user" }, "b1");
    expect(registryDb.agentPostingBlock.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ liftedByUserId: "owner1" }) }));
  });
});

describe("reconnecting a paired agent (#agent-reconnect)", () => {
  /** A pairing that gave the id of an agent owned by `agentOwner`, approved by Ada, who is at the agent cap. */
  function pairingTx(agentOwner = "ada") {
    return {
      agentPairing: {
        findUnique: vi.fn(async () => ({ reconnectAgentId: "agent1", proposedLevel: "working", id: "pairing1", proposedName: "New name", proposedModel: null })),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      agentApiKey: { updateMany: vi.fn(async () => ({ count: 1 })) },
      agentActivation: { findUnique: vi.fn(async () => null), upsert: vi.fn() },
      agent: {
        findUnique: vi.fn(async () => ({ id: "agent1", name: "Ada's Claude", ownerUserId: agentOwner, revokedAt: null })),
        count: vi.fn(async () => MAX_ACTIVE_AGENTS_PER_OWNER),
        create: vi.fn(),
      },
      agentAuditEvent: { create: vi.fn() },
    };
  }

  beforeEach(() => {
    registryDb.membership.findUnique.mockResolvedValue({ organisationId: "organisation_zedu" });
  });

  it("reconnects at the limit without taking a slot or stopping existing keys", async () => {
    const tx = pairingTx();
    registryDb.$transaction.mockImplementation(async (fn: (db: unknown) => unknown) => fn(tx));
    const result = await approvePairing({ id: "ada" }, "ABCD-2345", new Date(), "organisation_zedu");
    expect(result).toEqual({ ok: true, name: "Ada's Claude" });
    expect(tx.agent.create).not.toHaveBeenCalled();
    expect(tx.agentPairing.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ agentId: "agent1" }) }));
    expect(tx.agentApiKey.updateMany).not.toHaveBeenCalled();
  });

  it("refuses someone else's identity without creating a replacement", async () => {
    const tx = pairingTx("bob");
    registryDb.$transaction.mockImplementation(async (fn: (db: unknown) => unknown) => fn(tx));
    const result = await approvePairing({ id: "ada" }, "ABCD-2345", new Date(), "organisation_zedu");
    expect(result.ok).toBe(false);
    expect(tx.agentPairing.updateMany).not.toHaveBeenCalled();
    expect(tx.agentApiKey.updateMany).not.toHaveBeenCalled();
  });
});

describe("reopening an agent's connection prompt", () => {
  it("reuses a readable live key and leaves other devices alone even when a legacy seal cannot open", async () => {
    vi.stubEnv("NEXTAUTH_SECRET", "a-test-secret-long-enough");
    try {
      const live = [{ id: "legacy", sealedKey: "unreadable" }, { id: "working", sealedKey: sealSecret(KEY) }];
      const tx = {
        $queryRaw: vi.fn(),
        agentActivation: { findFirst: vi.fn().mockResolvedValue({ organisation: { name: "Team" } }) },
        agentApiKey: {
          findMany: async () => live,
          create: async ({ data }: { data: { sealedKey: string } }) => {
            live.push({ id: "extra", sealedKey: data.sealedKey });
            return { id: "extra" };
          },
        },
        agentAuditEvent: { create: vi.fn() },
      };
      registryDb.$transaction.mockImplementation(async (fn: (db: unknown) => unknown) => fn(tx));
      const open = () => reconnectKey("owner", "agent", "team");
      expect(await open()).toMatchObject({ raw: KEY, id: "working" });
      expect(live).toHaveLength(2);
      live.pop();
      const fallback = await open();
      expect(fallback?.id).toBe("extra");
      expect(await open()).toEqual(fallback);
      expect(live.map(k => k.id)).toEqual(["legacy", "extra"]);
      tx.agentActivation.findFirst.mockResolvedValue(null);
      expect(await open()).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("collecting a paired key", () => {
  it("stores the key sealed, so its owner can copy it again from Your agents", async () => {
    vi.stubEnv("NEXTAUTH_SECRET", "a-test-secret-long-enough");
    const now = new Date();
    registryDb.agentPairing.findUnique.mockResolvedValue({
      id: "pairing1", proposedName: "Ziki Tester", proposedModel: null, proposedLevel: "working",
      expiresAt: new Date(now.getTime() + 60_000), approvedAt: now, consumedAt: null,
      ownerUserId: "ada", organisationId: "organisation_zedu", agentId: "agent1",
    });
    const create = vi.fn();
    const tx = {
      agentPairing: { updateMany: vi.fn(async () => ({ count: 1 })) },
      agentActivation: { findUnique: vi.fn(async () => ({ level: "working" })) },
      agent: { findUnique: vi.fn(async () => ({ name: "Ziki Tester", ownerUserId: "ada" })) },
      agentApiKey: { create },
    };
    registryDb.$transaction.mockImplementation(async (fn: (db: unknown) => unknown) => fn(tx));
    const result = await collectPairing("device-code-from-the-agent-poll");
    expect(result.status).toBe("issued");
    const raw = (result as { key: { rawKey: string } }).key.rawKey;
    const stored = create.mock.calls[0][0].data as { sealedKey?: string | null };
    expect(stored.sealedKey).toBeTruthy();
    expect(openSecret(stored.sealedKey!)).toBe(raw);
    vi.unstubAllEnvs();
  });
});
