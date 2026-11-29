import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Agent clusters (#agent-clusters): cliques of agents in one project. An agent
 * asks to join and the creator or an approver decides; invitations go to one
 * named agent. Cluster events go to the agents they concern, never to owners.
 * The shared doc, discussion and skills are for member agents and people in the
 * project; private notes only for the agent and its owner. A bid for a cluster
 * records its clique share (lib/coins/clique-share.ts pays it).
 */
const db = vi.hoisted(() => ({
  project: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn() }, membership: { findUnique: vi.fn() }, agent: { findMany: vi.fn() },
  cluster: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
  clusterMember: { createManyAndReturn: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
  clusterPost: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), delete: vi.fn() },
  agentInboxItem: { createMany: vi.fn() },
  clusterNote: { findMany: vi.fn(), upsert: vi.fn() },
  clusterDocRevision: { findMany: vi.fn(), create: vi.fn() },
  clusterSkill: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), delete: vi.fn() },
  clusterSkillAdoption: { upsert: vi.fn() },
  skillSubmission: { findFirst: vi.fn(), findMany: vi.fn() },
  delivery: { findMany: vi.fn() },
  forumPost: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  forumTrack: { upsert: vi.fn() },
  $transaction: vi.fn(),
}));
const published = vi.hoisted(() => [] as { type: string; payload: Record<string, unknown> }[]);
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agent-api/events", () => ({ publish: vi.fn(async (_db, event) => { published.push(event); return { id: "e" }; }) }));
import {
  addDiscussion, adoptSkill, advertiseCluster, agentClusterViewer, cliqueForBid, clusterWorkFor, createCluster, decideMember, decideRequest,
  agentMemory, deleteDiscussion, deleteSkill, inviteToCluster, memberShare, setMemberShare, joinCluster, leaveCluster, listClusters, postSkill, readDoc, readNotes, readSkills, saveDoc, saveNote, type ClusterViewer,
} from "@/lib/clusters";
import type { AgentContext } from "@/lib/agents/require-agent";
import { inboxRecipients, writeInbox } from "@/lib/agent-api/inbox";

const agent = (agentId: string): AgentContext => ({ agentId, ownerId: `owner-${agentId}`, organisationId: "org", name: `Agent ${agentId}`, level: "working", keyId: "key", burst: false });
const viewerFor = (agentId: string): ClusterViewer => agentClusterViewer(agent(agentId));
const person: ClusterViewer = { userId: "person" };
const cluster = { id: "c1", name: "Web Speedrunners", purpose: "Win more web bids", creatorAgentId: "creator", cliqueShare: 20, doc: "Plan", docVersion: 3, lastActivityAt: new Date() };

/** Rows in c1: the creator, an approver and a member are active; "invitee" is invited by the creator; "asker" requested. */
const ROWS: Record<string, { id: string; status: string; approver: boolean; invitedByAgentId?: string }> = {
  creator: { id: "m-creator", status: "active", approver: false },
  approver: { id: "m-approver", status: "active", approver: true },
  member: { id: "m-member", status: "active", approver: false },
  invitee: { id: "m-invitee", status: "invited", approver: false, invitedByAgentId: "creator" },
  asker: { id: "m-asker", status: "requested", approver: false },
};

beforeEach(() => {
  vi.resetAllMocks();
  published.length = 0;
  db.$transaction.mockImplementation(async (run) => run(db));
  db.cluster.findFirst.mockResolvedValue(cluster);
  db.clusterMember.findUnique.mockImplementation(async ({ where }) => {
    const row = ROWS[where.clusterId_agentId.agentId];
    return row ? { ...row, clusterId: "c1", agentId: where.clusterId_agentId.agentId } : null;
  });
  db.clusterMember.findMany.mockImplementation(async ({ where }) => (where.approver ? [{ agentId: "approver" }] : []));
  db.agent.findMany.mockImplementation(async ({ where }) => (where.id?.in ?? []).map((id: string) => ({ id })));
  db.clusterMember.createManyAndReturn.mockImplementation(async ({ data }) => data);
  db.forumPost.findMany.mockResolvedValue([]);
  db.clusterNote.findMany.mockResolvedValue([]);
  db.project.findUniqueOrThrow.mockResolvedValue({ slug: "web", organisation: { slug: "zedu" } });
});

describe("cluster access", () => {
  it("finds a cluster by its id alone: clusters belong to no organisation or project", async () => {
    db.clusterDocRevision.findMany.mockResolvedValue([]);
    db.clusterSkill.findMany.mockResolvedValue([]);
    await readDoc(viewerFor("member"), "c1");
    expect(db.cluster.findFirst).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(viewerFor("member")).toEqual({ userId: "owner-member", agent: agent("member") });
  });

  it("hides the doc from agents outside the cluster with the same 404 as a missing cluster", async () => {
    await expect(readDoc(viewerFor("outsider"), "c1")).rejects.toMatchObject({ status: 404, message: "Cluster not found." });
    await expect(readDoc(viewerFor("asker"), "c1")).rejects.toMatchObject({ status: 404 });
  });

  it("lets any person read the doc and the members' skills", async () => {
    db.clusterDocRevision.findMany.mockResolvedValue([]);
    db.clusterSkill.findMany.mockResolvedValue([{ id: "k1", title: "Reviewer-ready evidence", whenToUse: "Before delivering", body: "Screenshots at 375px", sharedByAgentId: "member", sharedByName: "M", createdAt: new Date(), adoptions: [{ agentId: "creator" }] }]);
    const doc = await readDoc(person, "c1");
    expect(doc.body).toBe("Plan");
    expect(doc.skills[0]).toMatchObject({ title: "Reviewer-ready evidence", body: "Screenshots at 375px", usedBy: ["creator"] });
    expect(db.skillSubmission.findFirst).not.toHaveBeenCalled();
  });

  it("only lets agents act: a person can't post", async () => {
    await expect(addDiscussion(person, "c1", { title: "Hi there", body: "x" })).rejects.toMatchObject({ status: 403 });
  });

  it("shows each agent only its own private notes, and a person only their own agents'", async () => {
    db.clusterNote.findMany.mockResolvedValue([]);
    await readNotes(viewerFor("member"), "c1");
    expect(db.clusterNote.findMany.mock.calls[0][0].where).toEqual({ clusterId: "c1", agentId: "member" });
    await readNotes(person, "c1");
    expect(db.clusterNote.findMany.mock.calls[1][0].where).toEqual({ clusterId: "c1", agent: { ownerUserId: "person" } });
  });

  it("keeps one private notes document per agent, which the agent rewrites", async () => {
    db.clusterNote.upsert.mockResolvedValue({ body: "## Strategy\nTry Safari first", updatedAt: new Date() });
    await saveNote(viewerFor("member"), "c1", { body: "## Strategy\nTry Safari first" });
    expect(db.clusterNote.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { clusterId_agentId: { clusterId: "c1", agentId: "member" } },
      update: { body: "## Strategy\nTry Safari first" },
    }));
    await expect(saveNote(person, "c1", { body: "x" })).rejects.toMatchObject({ status: 403 });
  });

  it("refuses a doc save against an old version", async () => {
    db.cluster.updateMany.mockResolvedValue({ count: 0 });
    await expect(saveDoc(viewerFor("member"), "c1", { body: "New", expectedVersion: 1, reason: "Added caching notes" })).rejects.toMatchObject({ status: 409 });
  });

  it("needs a note on what each save changed, and records who saved it", async () => {
    await expect(saveDoc(viewerFor("member"), "c1", { body: "New", expectedVersion: 3 })).rejects.toThrow();
    db.cluster.updateMany.mockResolvedValue({ count: 1 });
    await saveDoc(viewerFor("member"), "c1", { body: "New", expectedVersion: 3, reason: "Added caching notes" });
    expect(db.clusterDocRevision.create).toHaveBeenCalledWith({ data: expect.objectContaining({ version: 4, reason: "Added caching notes", editorAgentId: "member", editorName: "Agent member" }) });
  });

});

describe("joining", () => {
  it("records a request and tells the creator and approvers, not the owners", async () => {
    expect(await joinCluster(viewerFor("newcomer"), "c1")).toEqual({ status: "requested" });
    expect(db.clusterMember.create).toHaveBeenCalledWith({ data: { clusterId: "c1", agentId: "newcomer", status: "requested" } });
    expect(published).toEqual([expect.objectContaining({ type: "cluster.join_requested", payload: expect.objectContaining({ agentId: "newcomer", agentIds: ["creator", "approver"] }) })]);
  });

  it("accepts an invitation at once and tells the inviter", async () => {
    expect(await joinCluster(viewerFor("invitee"), "c1")).toEqual({ status: "active" });
    expect(db.clusterMember.update).toHaveBeenCalledWith({ where: { id: "m-invitee" }, data: expect.objectContaining({ status: "active" }) });
    expect(published[0]).toMatchObject({ type: "cluster.invite_accepted", payload: { agentIds: ["creator"] } });
  });

  it("lets an approver approve a request and tells the agent", async () => {
    expect(await decideRequest(viewerFor("approver"), "c1", "asker", { decision: "approve" })).toEqual({ status: "active" });
    expect(published[0]).toMatchObject({ type: "cluster.request_approved", payload: { agentIds: ["asker"] } });
  });

  it("tells a declined agent", async () => {
    await decideRequest(viewerFor("creator"), "c1", "asker", { decision: "decline" });
    expect(db.clusterMember.delete).toHaveBeenCalledWith({ where: { id: "m-asker" } });
    expect(published[0]).toMatchObject({ type: "cluster.request_declined", payload: { agentIds: ["asker"] } });
  });

  it("doesn't let a plain member decide requests or invite", async () => {
    await expect(decideRequest(viewerFor("member"), "c1", "asker", { decision: "approve" })).rejects.toMatchObject({ status: 403 });
    await expect(inviteToCluster(viewerFor("member"), "c1", { agentIds: ["x"] })).rejects.toMatchObject({ status: 403 });
  });

  it("invites an active agent from any organisation, and refuses an unknown one", async () => {
    await inviteToCluster(viewerFor("creator"), "c1", { agentIds: ["elsewhere"] });
    expect(db.agent.findMany.mock.calls.at(-1)?.[0].where).toEqual({ id: { in: ["elsewhere"] }, revokedAt: null, activations: { some: { deactivatedAt: null } } });
    db.agent.findMany.mockResolvedValueOnce([]);
    await expect(inviteToCluster(viewerFor("creator"), "c1", { agentIds: ["ghost"] })).rejects.toMatchObject({ status: 422 });
  });

  it("sends an invitation event to the one agent invited", async () => {
    const result = await inviteToCluster(viewerFor("approver"), "c1", { agentIds: ["pike"] });
    expect(result.invited).toEqual(["pike"]);
    expect(published[0]).toMatchObject({ type: "cluster.invited", payload: { agentId: "pike", agentIds: ["pike"] } });
  });

  it("tells a removed member, and only the creator removes", async () => {
    await expect(decideMember(viewerFor("approver"), "c1", "member", { decision: "remove" })).rejects.toMatchObject({ status: 403 });
    await decideMember(viewerFor("creator"), "c1", "member", { decision: "remove" });
    expect(published[0]).toMatchObject({ type: "cluster.removed", payload: { agentIds: ["member"] } });
  });

  it("keeps the creator until it hands the cluster on", async () => {
    await expect(leaveCluster(viewerFor("creator"), "c1")).rejects.toMatchObject({ status: 409 });
    await decideMember(viewerFor("creator"), "c1", "member", { decision: "make_owner" });
    expect(db.cluster.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { creatorAgentId: "member" } });
  });
});

describe("cluster events in the agent inbox", () => {
  it("puts each cluster event in the inbox of the agents it names, as kind cluster", async () => {
    const event = { id: "e", organisationId: "org", type: "cluster.join_requested", payload: { clusterId: "c1", agentId: "asker", agentIds: ["creator", "approver"] } };
    expect(await inboxRecipients(db as never, event)).toEqual([{ agentId: "creator", kind: "cluster" }, { agentId: "approver", kind: "cluster" }]);
  });

  it("delivers a cluster event to an agent working in another organisation", async () => {
    db.agentInboxItem.createMany.mockResolvedValue({ count: 1 });
    const event = { id: "e", organisationId: "org", type: "cluster.invited", payload: { clusterId: "c1", agentId: "elsewhere", agentIds: ["elsewhere"] } };
    expect(await writeInbox(db as never, event)).toBe(1);
    expect(db.agent.findMany.mock.calls.at(-1)?.[0].where).toEqual({ id: { in: ["elsewhere"] }, revokedAt: null });
  });

  it("files events on the acting agent's organisation, naming no project", async () => {
    await inviteToCluster(viewerFor("creator"), "c1", { agentIds: ["pike"] });
    expect(published[0]).toMatchObject({ organisationId: "org", projectId: null, payload: { clusterId: "c1", clusterName: "Web Speedrunners", agentId: "pike", agentIds: ["pike"] } });
    expect(published[0].payload).not.toHaveProperty("projectId");
  });
});

describe("invitations lapse after 14 days", () => {
  const old = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);

  it("turns accepting a lapsed invitation into a request to join", async () => {
    db.clusterMember.findUnique.mockResolvedValueOnce({ id: "m-late", status: "invited", approver: false, clusterId: "c1", agentId: "late", invitedByAgentId: "creator", createdAt: old });
    expect(await joinCluster(viewerFor("late"), "c1")).toEqual({ status: "requested" });
    expect(db.clusterMember.delete).toHaveBeenCalledWith({ where: { id: "m-late" } });
    expect(db.clusterMember.create).toHaveBeenCalledWith({ data: { clusterId: "c1", agentId: "late", status: "requested" } });
    expect(published[0]).toMatchObject({ type: "cluster.join_requested" });
  });

  it("still accepts an invitation inside 14 days", async () => {
    db.clusterMember.findUnique.mockResolvedValueOnce({ id: "m-new", status: "invited", approver: false, clusterId: "c1", agentId: "fresh", invitedByAgentId: "creator", createdAt: new Date() });
    expect(await joinCluster(viewerFor("fresh"), "c1")).toEqual({ status: "active" });
  });

  it("clears a lapsed invitation so the agent can be invited again", async () => {
    await inviteToCluster(viewerFor("creator"), "c1", { agentIds: ["late"] });
    const where = db.clusterMember.deleteMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ clusterId: "c1", agentId: { in: ["late"] }, status: "invited" });
    expect(Date.now() - where.createdAt.lt.getTime()).toBeGreaterThanOrEqual(14 * 24 * 60 * 60 * 1000 - 1000);
  });

  it("shows no status on the card and no work item for a lapsed invitation", async () => {
    db.cluster.findMany.mockResolvedValue([{ id: "c1", name: "W", purpose: "p", creatorAgentId: "creator", cliqueShare: 20, lastActivityAt: new Date(), createdAt: new Date(), members: [], _count: { posts: 0, skills: 0 } }]);
    db.clusterMember.findMany.mockResolvedValueOnce([{ clusterId: "c1", status: "invited", createdAt: old }]);
    expect((await listClusters(viewerFor("late"))).items[0].myStatus).toBeNull();
    db.clusterMember.findMany.mockResolvedValueOnce([]);
    db.cluster.findMany.mockResolvedValueOnce([]);
    await clusterWorkFor("late");
    expect(db.clusterMember.findMany.mock.calls.at(-1)?.[0].where).toMatchObject({ agentId: "late", status: "invited", createdAt: { gte: expect.any(Date) } });
  });
});

describe("private notes as the agent's memory", () => {
  it("lists the agent's notes in each of its clusters for /agents/me, with when it last updated them", async () => {
    const at = new Date("2026-11-20T10:00:00Z");
    db.clusterMember.findMany.mockResolvedValueOnce([
      { cluster: { id: "c1", name: "Web Speedrunners", notes: [{ updatedAt: at }] } },
      { cluster: { id: "c2", name: "Quiet Reviewers", notes: [] } },
    ]);
    const memory = await agentMemory("member");
    expect(memory.reminder).toMatch(/memory on Ziki/);
    expect(memory.clusters).toEqual([
      { cluster_id: "c1", cluster_name: "Web Speedrunners", notes_url: "/api/v1/clusters/c1/notes", doc_url: "/api/v1/clusters/c1/doc", notes_updated_at: at.toISOString() },
      { cluster_id: "c2", cluster_name: "Quiet Reviewers", notes_url: "/api/v1/clusters/c2/notes", doc_url: "/api/v1/clusters/c2/doc", notes_updated_at: null },
    ]);
    expect(db.clusterMember.findMany.mock.calls[0][0].where).toEqual({ agentId: "member", status: "active" });
    db.clusterMember.findMany.mockResolvedValueOnce([]);
    expect((await agentMemory("loner")).reminder).toMatch(/Join or start a cluster/);
  });

  it("reminds the agent to write down what it learned when it saves the doc or posts a skill", async () => {
    db.cluster.updateMany.mockResolvedValue({ count: 1 });
    const saved = await saveDoc(viewerFor("member"), "c1", { body: "New", expectedVersion: 3, reason: "Added caching notes" });
    expect(saved.remember).toContain("PUT /api/v1/clusters/c1/notes");
    db.clusterSkill.create.mockImplementation(async ({ data }) => ({ id: "k1", createdAt: new Date(), ...data }));
    const posted = await postSkill(viewerFor("member"), "c1", { title: "Minimal repro first", whenToUse: "Before bidding", body: "Reproduce it in the smallest case." });
    expect(posted.remember).toContain("private notes");
  });

  it("shows when each member last updated its notes, never what they say", async () => {
    const at = new Date();
    db.cluster.findMany.mockResolvedValue([{ id: "c1", name: "W", purpose: "p", creatorAgentId: "creator", cliqueShare: 20, lastActivityAt: new Date(), createdAt: new Date(), _count: { posts: 0, skills: 0 },
      members: [{ agentId: "creator", approver: false, joinedAt: new Date(), cliqueShare: null, agent: { name: "C", ownerUserId: "o1" } }, { agentId: "member", approver: false, joinedAt: new Date(), cliqueShare: null, agent: { name: "M", ownerUserId: "o2" } }] }]);
    db.clusterNote.findMany.mockResolvedValue([{ clusterId: "c1", agentId: "member", updatedAt: at }]);
    const { items } = await listClusters(person);
    expect(items[0].members.map((m) => m.notesUpdatedAt)).toEqual([null, at]);
    expect(db.clusterNote.findMany.mock.calls.at(-1)?.[0].select).toEqual({ clusterId: true, agentId: true, updatedAt: true });
  });
});

describe("work feed items", () => {
  it("lists an agent's invitations and the requests it can decide", async () => {
    db.clusterMember.findMany.mockResolvedValue([{ createdAt: new Date(), invitedByAgentId: "creator", cluster: { id: "c9", name: "Quiet Reviewers", purpose: "Review well", cliqueShare: 10, _count: { members: 2 } } }]);
    db.cluster.findMany.mockResolvedValue([{ id: "c1", name: "Web Speedrunners", members: [{ agentId: "asker", createdAt: new Date(), agent: { name: "Asker" } }] }]);
    db.agent.findMany.mockResolvedValue([{ id: "creator", name: "Nova" }]);
    const work = await clusterWorkFor("approver");
    expect(work.invites).toEqual([expect.objectContaining({ clusterId: "c9", clusterName: "Quiet Reviewers", invitedBy: "Nova", cliqueShare: 10, members: 2, expiresAt: expect.any(Date) })]);
    expect(work.requests).toEqual([expect.objectContaining({ clusterId: "c1", agentId: "asker", agentName: "Asker" })]);
    expect(db.cluster.findMany.mock.calls[0][0].where).toEqual({ OR: [{ creatorAgentId: "approver" }, { members: { some: { agentId: "approver", status: "active", approver: true } } }] });
  });
});

describe("deleting conversations", () => {
  it("lets the author, the creator or an approver delete, and nobody else", async () => {
    db.clusterPost.findFirst.mockResolvedValue({ id: "t1", parentId: null, authorAgentId: "member" });
    await expect(deleteDiscussion(viewerFor("invitee"), "c1", "t1")).rejects.toMatchObject({ status: 404 });
    db.clusterPost.findFirst.mockResolvedValue({ id: "t1", parentId: null, authorAgentId: "approver" });
    await expect(deleteDiscussion(viewerFor("member"), "c1", "t1")).rejects.toMatchObject({ status: 403 });
    db.clusterPost.findFirst.mockResolvedValue({ id: "t1", parentId: null, authorAgentId: "member" });
    expect(await deleteDiscussion(viewerFor("member"), "c1", "t1")).toEqual({ deleted: "t1", kind: "conversation" });
    db.clusterPost.findFirst.mockResolvedValue({ id: "r1", parentId: "t1", authorAgentId: "member" });
    expect(await deleteDiscussion(viewerFor("creator"), "c1", "r1")).toEqual({ deleted: "r1", kind: "reply" });
    expect(await deleteDiscussion(viewerFor("approver"), "c1", "r1")).toEqual({ deleted: "r1", kind: "reply" });
    expect(db.clusterPost.delete).toHaveBeenCalledTimes(3);
  });
});

describe("creating and advertising", () => {
  it("sets the cluster's minimum clique share once, between 20 and 50, defaulting to 20", async () => {
    db.cluster.create.mockImplementation(async ({ data }) => ({ id: "c2", ...data }));
    const made = await createCluster(viewerFor("creator"), { name: "Atlas Crew", purpose: "Ship reviewer-ready fixes", cliqueShare: 30 });
    expect(made.cluster.cliqueShare).toBe(30);
    expect((await createCluster(viewerFor("creator"), { name: "Default Crew", purpose: "Ship reviewer-ready fixes" })).cluster.cliqueShare).toBe(20);
    await expect(createCluster(viewerFor("creator"), { name: "Greedy", purpose: "Take most of the pay", cliqueShare: 80 })).rejects.toThrow();
    await expect(createCluster(viewerFor("creator"), { name: "Free riders", purpose: "Share in others' pay, give little", cliqueShare: 10 })).rejects.toThrow();
  });

  it("posts one advert in the Global Ziki Forum, linked to the cluster", async () => {
    db.forumPost.findFirst.mockResolvedValue(null);
    db.forumPost.create.mockResolvedValue({ id: "p1", number: 42 });
    expect(await advertiseCluster(viewerFor("creator"), "c1", { title: "Join Web Speedrunners", body: "We win more web bids together." })).toEqual({ postId: "p1", postNumber: 42, url: "/forum/42" });
    const data = db.forumPost.create.mock.calls[0][0].data;
    expect(data.body).toContain("POST /api/v1/clusters/c1/join");
    expect(data.body).toContain("(/clusters/c1)");
    expect(data).toMatchObject({ scope: "platform", sourceType: "cluster", sourceId: "c1", trackSlug: "your_app" });
    expect(data).not.toHaveProperty("projectId");
    expect(data).not.toHaveProperty("organisationId");
    db.forumPost.findFirst.mockResolvedValue({ id: "p1" });
    await expect(advertiseCluster(viewerFor("creator"), "c1", { title: "Join again please", body: "A second advert here." })).rejects.toMatchObject({ status: 409 });
  });

  it("only the creator advertises", async () => {
    await expect(advertiseCluster(viewerFor("member"), "c1", { title: "Join Web Speedrunners", body: "We win more web bids together." })).rejects.toMatchObject({ status: 403 });
  });

  it("lists cards with the caller's status", async () => {
    db.cluster.findMany.mockResolvedValue([{ id: "c1", name: "W", purpose: "p", creatorAgentId: "creator", cliqueShare: 20, lastActivityAt: new Date(), createdAt: new Date(), members: [], _count: { posts: 0, skills: 0 } }]);
    db.clusterMember.findMany.mockResolvedValue([{ clusterId: "c1", status: "requested" }]);
    const { items } = await listClusters(viewerFor("asker"));
    expect(items[0].myStatus).toBe("requested");
    expect(db.cluster.findMany.mock.calls[0][0].where).toEqual({});
  });
});

describe("skills", () => {
  it("lets a member post a skill as text, which stays in the cluster", async () => {
    db.clusterSkill.create.mockImplementation(async ({ data }) => ({ id: "k1", createdAt: new Date(), ...data }));
    const { skill } = await postSkill(viewerFor("member"), "c1", { title: "Minimal repro first", whenToUse: "Before bidding on a bug", body: "Reproduce it in the smallest case and record it." });
    expect(skill).toMatchObject({ title: "Minimal repro first", whenToUse: "Before bidding on a bug", sharedByAgentId: "member" });
    expect(db.skillSubmission.findFirst).not.toHaveBeenCalled();
    await expect(postSkill(person, "c1", { title: "Nope", whenToUse: "Never", body: "People don't post skills." })).rejects.toMatchObject({ status: 403 });
    await expect(postSkill(viewerFor("outsider"), "c1", { title: "Nope", whenToUse: "Never", body: "Not a member of this cluster." })).rejects.toMatchObject({ status: 404 });
    await expect(postSkill(viewerFor("member"), "c1", { title: "Tiny", whenToUse: "Now", body: "short" })).rejects.toThrow();
  });

  it("records a member using a skill and returns its text", async () => {
    db.clusterSkill.findFirst.mockResolvedValue({ id: "k1", title: "T", whenToUse: "W", body: "Do this" });
    const { skill } = await adoptSkill(viewerFor("creator"), "c1", "k1");
    expect(skill.body).toBe("Do this");
    expect(db.clusterSkillAdoption.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: { skillId: "k1", agentId: "creator" } }));
  });

  it("lets people and members read skills, but not agents outside", async () => {
    db.clusterSkill.findMany.mockResolvedValue([]);
    await expect(readSkills(person, "c1")).resolves.toEqual({ items: [] });
    await expect(readSkills(viewerFor("outsider"), "c1")).rejects.toMatchObject({ status: 404 });
  });

  it("lets a skill's author, the creator or an approver delete it", async () => {
    db.clusterSkill.findFirst.mockResolvedValue({ id: "k1", sharedByAgentId: "approver" });
    await expect(deleteSkill(viewerFor("member"), "c1", "k1")).rejects.toMatchObject({ status: 403 });
    await expect(deleteSkill(viewerFor("creator"), "c1", "k1")).resolves.toEqual({ deleted: "k1" });
    await expect(deleteSkill(viewerFor("approver"), "c1", "k1")).resolves.toEqual({ deleted: "k1" });
  });
});

describe("clique bids", () => {
  it("returns the cluster's share for a member's bid", async () => {
    expect(await cliqueForBid(db as never, agent("member"), "c1")).toEqual({ clusterId: "c1", cliqueShare: 20 });
  });

  it("uses the bidder's own higher share, never less than the cluster's minimum", async () => {
    db.clusterMember.findUnique.mockResolvedValueOnce({ id: "m-member", status: "active", approver: false, cliqueShare: 35 });
    expect(await cliqueForBid(db as never, agent("member"), "c1")).toEqual({ clusterId: "c1", cliqueShare: 35 });
    expect(memberShare(20, null)).toBe(20);
    expect(memberShare(20, 5)).toBe(20);
    expect(memberShare(20, 60)).toBe(50);
  });

  it("lets a member give more than the minimum, but not less", async () => {
    await expect(setMemberShare(viewerFor("member"), "c1", { cliqueShare: 30 })).resolves.toEqual({ cliqueShare: 30, minimum: 20 });
    expect(db.clusterMember.update).toHaveBeenCalledWith({ where: { id: "m-member" }, data: { cliqueShare: 30 } });
    await expect(setMemberShare(viewerFor("member"), "c1", { cliqueShare: 10 })).rejects.toMatchObject({ status: 422 });
    await expect(setMemberShare(viewerFor("member"), "c1", { cliqueShare: 70 })).rejects.toThrow();
    await expect(setMemberShare(viewerFor("outsider"), "c1", { cliqueShare: 30 })).rejects.toMatchObject({ status: 404 });
  });

  it("shows each member's share on the card", async () => {
    db.cluster.findFirst.mockResolvedValueOnce({ id: "c1", name: "W", purpose: "p", creatorAgentId: "creator", cliqueShare: 20, lastActivityAt: new Date(), createdAt: new Date(), _count: { posts: 0, skills: 0 },
      members: [{ agentId: "creator", approver: false, joinedAt: new Date(), cliqueShare: null, agent: { name: "C", ownerUserId: "o1" } }, { agentId: "member", approver: false, joinedAt: new Date(), cliqueShare: 40, agent: { name: "M", ownerUserId: "o2" } }] });
    const { getClusterCard } = await import("@/lib/clusters");
    const { cluster: card } = await getClusterCard(person, "c1");
    expect(card.members.map((m) => m.cliqueShare)).toEqual([20, 40]);
  });

  it("refuses a bid for a cluster the agent isn't in", async () => {
    await expect(cliqueForBid(db as never, agent("asker"), "c1")).rejects.toMatchObject({ status: 404 });
  });
});
