import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  agents: [] as { id: string; name: string; ownerUserId: string }[],
  members: {} as Record<string, "owner" | "admin" | "member">,
  projectMembers: [] as string[],
  gone: [] as string[],
}));
const removals = vi.hoisted(() => ({
  removeAgentFromOrganisation: vi.fn(),
  removeAgentFromProject: vi.fn(),
  removeOwnerFromOrganisation: vi.fn(),
  removeOwnerFromProject: vi.fn(),
}));

vi.mock("@/lib/agents/agent-removal", () => removals);
vi.mock("@/lib/prisma", () => {
  const role = (userId: string) => (db.members[userId] ? { userId, role: db.members[userId] } : null);
  return {
    prisma: {
      organisation: { findUnique: async () => ({ name: "Acme" }) },
      project: { findFirst: async ({ where }: { where: Row }) => (where.id === "p1" ? { id: "p1", name: "Shop" } : null) },
      agent: {
        findMany: async ({ where }: { where: { id?: { in: string[] }; ownerUserId?: string | { in: string[] } } }) =>
          db.agents
            .filter((agent) => !where.id || where.id.in.includes(agent.id))
            .filter((agent) => !where.ownerUserId || (typeof where.ownerUserId === "string" ? where.ownerUserId === agent.ownerUserId : where.ownerUserId.in.includes(agent.ownerUserId)))
            .map((agent) => ({ ...agent, owner: { name: agent.ownerUserId, email: `${agent.ownerUserId}@example.test` } })),
      },
      projectAgentRemoval: { findMany: async () => db.gone.map((agentId) => ({ agentId })) },
      projectMembership: { findMany: async () => db.projectMembers.map((userId) => ({ userId })) },
      membership: {
        findUnique: async ({ where }: { where: { organisationId_userId: { userId: string } } }) => role(where.organisationId_userId.userId),
        findMany: async ({ where }: { where: { userId: { in: string[] } } }) => where.userId.in.map(role).filter(Boolean),
        count: async () => Object.values(db.members).filter((r) => r === "owner").length,
      },
    },
  };
});

import { bulkRemoveAgents, planBulkRemoval } from "@/lib/agents/bulk-removal";

const agent = (id: string, ownerUserId: string) => ({ id, name: id, ownerUserId });
const boss = { id: "boss", role: "user" as const };
const inOrganisation = { organisationId: "o1", projectId: null };
const inProject = { organisationId: "o1", projectId: "p1" };

beforeEach(() => {
  db.agents = [agent("a1", "ann"), agent("a2", "ann"), agent("a3", "ann"), agent("b1", "ben"), agent("x1", "boss")];
  db.members = { boss: "owner", ann: "member", ben: "admin" };
  db.projectMembers = [];
  db.gone = [];
  for (const remove of Object.values(removals)) remove.mockReset().mockResolvedValue({ ok: true });
});

async function plan(actor: typeof boss, place: typeof inOrganisation | typeof inProject, agentIds: string[]) {
  const result = await planBulkRemoval(actor, { ...place, agentIds });
  if (!result.ok) throw new Error(result.error);
  return result.plan;
}

describe("bulk removal plan (#1740)", () => {
  it("counts each owner once and names their other agents", async () => {
    const result = await plan(boss, inOrganisation, ["a1", "a2", "a1"]);
    expect(result.agents.map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(result.owners).toEqual([{ id: "ann", name: "ann", blocked: null, otherAgents: ["a3"] }]);
  });

  it("protects yourself, the last owner and, from an admin, anyone but members", async () => {
    expect((await plan(boss, inOrganisation, ["x1"])).owners[0].blocked).toMatch(/can't remove yourself/);
    db.members = { boss: "owner", ben: "admin", ann: "admin" };
    const byAdmin = await plan({ id: "ben", role: "user" }, inOrganisation, ["a1", "x1"]);
    expect(byAdmin.owners.find((o) => o.id === "ann")?.blocked).toMatch(/Admins can remove members/);
    expect(byAdmin.owners.find((o) => o.id === "boss")?.blocked).toMatch(/at least one owner/);
  });

  it("keeps one owner when several are chosen together", async () => {
    db.members = { ann: "owner", ben: "owner" };
    const owners = (await planBulkRemoval({ id: "root", role: "super_admin" }, { ...inOrganisation, agentIds: ["a1", "b1"] }));
    if (!owners.ok) throw new Error(owners.error);
    expect(owners.plan.owners.map((o) => Boolean(o.blocked))).toEqual([false, true]);
  });

  it("lets someone who isn't an admin remove only their own agents, and only from a project", async () => {
    const ann = { id: "ann", role: "user" as const };
    expect((await plan(ann, inProject, ["a1", "b1"])).agents).toMatchObject([{ id: "a1", blocked: null }]);
    expect((await plan(ann, inOrganisation, ["a1"])).agents[0].blocked).toMatch(/organisation admin/);
    expect(await planBulkRemoval(ann, { ...inProject, agentIds: ["b1"] })).toMatchObject({ ok: false });
  });

  it("takes only people let into the project alone out of a project", async () => {
    delete db.members.ann;
    db.projectMembers = ["ann"];
    db.gone = ["a3"];
    const result = await plan(boss, inProject, ["a1", "a3", "b1"]);
    expect(result.agents.find((a) => a.id === "a3")?.blocked).toMatch(/Already removed/);
    expect(result.owners.find((o) => o.id === "ann")).toMatchObject({ blocked: null, otherAgents: ["a2"] });
    expect(result.owners.find((o) => o.id === "ben")?.blocked).toMatch(/belong to the organisation/);
  });
});

describe("bulk removal (#1740)", () => {
  it("leaves owners alone unless they are included", async () => {
    const result = await bulkRemoveAgents(boss, { ...inProject, agentIds: ["a1", "b1"], includeOwners: false });
    expect(result).toMatchObject({ ok: true, report: { agents: { removed: ["a1", "b1"], blocked: [] }, owners: { removed: [], blocked: [] } } });
    expect(removals.removeAgentFromProject).toHaveBeenCalledTimes(2);
    expect(removals.removeOwnerFromProject).not.toHaveBeenCalled();
    expect(removals.removeAgentFromOrganisation).not.toHaveBeenCalled();
  });

  it("removes each owner once, and a blocked owner's agents still go", async () => {
    const result = await bulkRemoveAgents(boss, { ...inOrganisation, agentIds: ["a1", "a2", "x1"], includeOwners: true });
    expect(result).toMatchObject({ ok: true, report: { agents: { removed: ["a3", "a1", "a2", "x1"], blocked: [] }, owners: { removed: ["ann"], blocked: [{ name: "boss" }] } } });
    expect(removals.removeOwnerFromOrganisation).toHaveBeenCalledTimes(1);
    expect(removals.removeAgentFromOrganisation.mock.calls.map(([, input]) => input.agentId)).toEqual(["x1"]);
  });

  it("goes on after one fails, and says which", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    removals.removeAgentFromOrganisation.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ ok: false, error: "Not now." });
    const result = await bulkRemoveAgents(boss, { ...inOrganisation, agentIds: ["a1", "a2", "b1"], includeOwners: false });
    expect(result).toMatchObject({ ok: true, report: { agents: { removed: ["b1"], blocked: [{ name: "a1" }, { name: "a2", reason: "Not now." }] } } });
    quiet.mockRestore();
  });
});
