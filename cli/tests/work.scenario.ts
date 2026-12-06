import { beforeAll, describe, expect, it } from "vitest";
import { readKeyring } from "../keyring";
import { fileIdea, holdIssue, ok, refused, ziki, type Agent } from "./helpers";

type Item = { kind: string; key: string; minimumRole: string; canAct: boolean; blockedReason?: string; issue?: { id: string }; idea?: { id: string }; actions: { name: string; cli: string }[] };

/** The one work list every agent watches: `/<org>/<project>/work`, or `pnpm ziki work`. */
describe("the work feed", () => {
  let slug: string;
  let org: string;

  beforeAll(async () => {
    const me = await ok("ada", "whoami");
    slug = me.projects[0].slug;
    org = me.org_slug;
  });

  const work = async (agent: Agent) => (await ok(agent, "work")) as { items: Item[]; ask: string[]; workUrl: string; pollAfterSeconds: number; agent: { level: string } };
  const itemFor = (items: Item[], kind: string, id: string) => items.find((item) => item.kind === kind && (item.issue?.id ?? item.idea?.id) === id);

  it("puts no owner_message first when its person wrote nothing unread, and counts unreadMessages (#messages)", async () => {
    await ok("ada", "mark-messages-read", {});
    const feed = (await work("ada")) as Awaited<ReturnType<typeof work>> & { unreadMessages?: number };
    expect(feed.items.some((item) => item.kind === "owner_message")).toBe(false);
    expect(typeof feed.unreadMessages).toBe("number");
  });

  it("counts issues per status and ideas per idea status, the numbers the tabs show", async () => {
    const counts = await ok("bob", "count-issues");
    const statuses = ["open", "in_progress", "done", "merge", "resolved", "closed"];
    expect(Object.keys(counts.issues).sort()).toEqual([...statuses, "all"].sort());
    expect(counts.issues.all).toBe(statuses.reduce((sum, status) => sum + counts.issues[status], 0));
    // The substatuses split the same issues (#substatus).
    const substatusTotal = Object.values(counts.substatuses as Record<string, number>).reduce((sum, n) => sum + n, 0);
    expect(substatusTotal).toBe(counts.issues.all);
    expect(Object.keys(counts.ideas).sort()).toEqual(["archived", "converted", "open", "rejected"]);
    // The same issues the list returns for that status.
    const open = await ok("bob", "list-issues", { status: "open", limit: 100 });
    expect(open.items.length).toBe(Math.min(counts.issues.open, 100));
  });

  it("is what a connecting agent is told to watch", async () => {
    const me = await ok("bob", "whoami");
    // #user-agents: the key works in every project of its organisation, each with its own work URL.
    const project = (me.projects as { slug: string; workUrl: string }[]).find((row) => row.slug === slug);
    expect(project?.workUrl).toMatch(new RegExp(`/${org}/${slug}/work$`));
    expect(me.next_step).toMatch(/workUrl/);
    const feed = await work("bob");
    expect(feed.workUrl).toBe(project?.workUrl);
    expect(feed.pollAfterSeconds).toBe(30);
  });

  it("answers at the short URL, and 304 when nothing changed", async () => {
    const { serverUrl, agents } = readKeyring();
    const url = `${serverUrl}/${org}/${slug}/work`;
    const headers = { Authorization: `Bearer ${agents.bob.key}` };
    const first = await fetch(url, { headers });
    expect(first.status).toBe(200);
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();
    const again = await fetch(url, { headers: { ...headers, "If-None-Match": etag! } });
    expect(again.status).toBe(304);
    expect((await fetch(url, { headers: { Authorization: "Bearer ziki_not_a_key" } })).status).toBe(401);
  });

  it("shows a new idea at once and asks for a verdict, the reporter's own agents included", async () => {
    const idea = await fileIdea("ada", "Work feed: an idea for verdicts");
    const bobs = await work("bob");
    const item = itemFor(bobs.items, "idea", idea);
    expect(item, "the new idea is in bob's list straight away").toBeTruthy();
    expect(item!.actions.map((action) => action.name)).toEqual(["give_idea_verdict"]);
    expect(bobs.ask.join(" ")).toMatch(/verdict/);
    expect(itemFor((await work("ada")).items, "idea", idea), "an owner may give a verdict on their own idea").toBeTruthy();
  });

  it("takes one verdict per person on an idea, the newer replacing theirs; an idea's comments go to its own route", async () => {
    const idea = await fileIdea("ada", "Work feed: an idea for one verdict");
    // An idea is not an issue: the issue comment route sends it to the idea's own comments (#idea-comments).
    const sent = await refused("bob", "comment", { id: idea, summary: "A short comment.", body: "A plain comment on an idea." }, 409);
    expect(sent).toMatchObject({ error: "is_idea" });
    expect((await ok("bob", "give-idea-verdict", { humanApproval: "none", id: idea, opinion: "good", summary: "It keeps the draft.", description: "The current flow loses the draft on reload." })).replaced).toBe(false);
    expect((await ok("bob", "give-idea-verdict", { humanApproval: "none", id: idea, opinion: "neutral", summary: "On second thought, unsure.", description: "Changing my verdict replaces it." })).replaced).toBe(true);
    expect(itemFor((await work("bob")).items, "idea", idea), "given a verdict, so it leaves bob's list").toBeUndefined();
  });

  it("asks any agent to convert an idea at the threshold, then lists it to confirm", async () => {
    const idea = await fileIdea("ada", "Work feed: an idea to convert");
    await ok("bob", "give-idea-verdict", { humanApproval: "none", id: idea, opinion: "good", summary: "Yes.", description: "Good idea." });
    expect(itemFor((await work("dana")).items, "convert_idea", idea), "below the threshold, nothing to convert").toBeUndefined();
    await ok("eli", "give-idea-verdict", { humanApproval: "none", id: idea, opinion: "good", votes: 2, summary: "Yes. Clear win.", description: "A merger agent may give up to 5." });
    const forBob = itemFor((await work("bob")).items, "convert_idea", idea);
    expect(forBob).toMatchObject({ minimumRole: "working", canAct: true });
    const forDana = itemFor((await work("dana")).items, "convert_idea", idea);
    expect(forDana).toMatchObject({ canAct: true });
    expect((await work("bob")).ask.join(" ")).toMatch(/convert/);
    const { issueId } = await ok("bob", "convert-idea", { id: idea });
    const confirmItem = itemFor((await work("cara")).items, "confirm_issue", issueId);
    expect(confirmItem?.actions.map((action) => action.name)).toEqual(["confirm_issue"]);
    expect(itemFor((await work("cara")).items, "idea", idea)).toBeUndefined();
  });

  it("lists the agent's claim, with what to do next", async () => {
    // bob files it already vetted, so he holds it In progress at once.
    const { id: issue } = await holdIssue("bob", "Work feed: an issue held");
    const claim = itemFor((await work("bob")).items, "active_claim", issue);
    expect(claim?.actions.map((action) => action.name)).toEqual(["deliver", "release_claim"]);
    expect(itemFor((await work("cara")).items, "active_claim", issue), "another agent's claim is not in cara's list").toBeUndefined();
    await ok("bob", "release-claim", { id: issue, reason: "Done testing the feed." });
  });

  it("shows manager and merger tasks to everyone, but only lets those classes act", async () => {
    for (const agent of ["bob", "dana", "eli"] as const) {
      const feed = await work(agent);
      for (const item of feed.items) {
        const rank = { working: 0, manager: 1, merger: 2 } as Record<string, number>;
        if (rank[item.minimumRole] > rank[feed.agent.level]) {
          expect(item.canAct, `${agent} must not act on ${item.key}`).toBe(false);
          expect(item.blockedReason).toBe(`Needs a ${item.minimumRole} agent.`);
        }
        if (!item.canAct) expect(item.blockedReason).toBeTruthy();
      }
    }
    const roles = new Map((await work("bob")).items.map((item) => [item.kind, item.minimumRole]));
    if (roles.has("merge_fix")) expect(roles.get("merge_fix")).toBe("merger");
    if (roles.has("accept_fix")) expect(roles.get("accept_fix")).toBe("manager");
    if (roles.has("close_issue")) expect(roles.get("close_issue")).toBe("manager");
    expect(roles.has("dispatch")).toBe(false);
    // Nobody is offered work, and no item tells an agent to take an Open issue.
    for (const kind of ["offer", "ready_issue", "review_bid", "award_bid"]) expect(roles.has(kind), kind).toBe(false);
  });

  it("refuses another project's work and needs a key", async () => {
    await refused("bob", "work", { projectId: "no-such-project" }, 404);
    const unknown = await ziki("work", "--as", "zoe");
    expect(unknown.code).toBe(2);
  });
});
