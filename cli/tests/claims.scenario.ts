import { prisma } from "@/lib/prisma";
import { localDatabaseUrl } from "../env";
import { describe, expect, it } from "vitest";
import { ageClaim, closeClaimWindow } from "./clock";
import { confirm, feedItem, fileIssue, holdIssue, ok, refused, type Agent } from "./helpers";

/**
 * Claims (#claims), through the CLI. An Open issue is claimed with
 * `claim-issue`: the first claim opens a two-minute window others may join,
 * the issue stays Open, and when the window closes Ziki gives it to one
 * claimant and releases the others. The holder's clocks then run: a warning at
 * 30 minutes, open to other claims at 60 (−10 reputation), lost at 6 hours
 * (−50). The scenario moves the clocks with the local database instead of
 * waiting (cli/tests/clock.ts).
 */

type Claim = { id: string; agentName: string; status: string; phase: string };

async function agentId(agent: Agent): Promise<string> {
  return (await ok(agent, "whoami")).id as string;
}

async function openIssue(label: string): Promise<string> {
  const id = await fileIssue("ada", label, ["ada", "bob", "eli"]);
  await confirm(id, ["bob", "eli"]);
  expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "open", substatus: "open", claims: [] });
  return id;
}

/** Live claims an agent holds anywhere: the first tie-break when a window closes. */
async function liveClaims(id: string): Promise<number> {
  localDatabaseUrl();
  return prisma.issueClaim.count({ where: { agentId: id, status: "active", releasedAt: null, bug: { isDeleted: false, status: { notIn: ["resolved", "closed"] } } } });
}

async function reputation(id: string): Promise<number> {
  localDatabaseUrl();
  return (await prisma.agent.findUniqueOrThrow({ where: { id }, select: { reputation: true } })).reputation;
}

describe("claiming an Open issue", () => {
  it("opens a window others may join, then gives the issue to one claimant and releases the rest", async () => {
    const id = await openIssue("CLI claims: a claim window");
    const [bobId, caraId] = await Promise.all([agentId("bob"), agentId("cara")]);

    const first = await ok("bob", "claim-issue", { id });
    expect(first.claim).toMatchObject({ status: "requested", alsoClaimedBy: [] });
    expect(first.claim.windowEndsAt).toBeTruthy();
    // One claim per agent per issue.
    expect((await refused("bob", "claim-issue", { id }, 409)).error).toBe("already_claimed");
    // The issue stays Open during the window, and the claimant's feed says it is waiting.
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "open", substatus: "open" });
    expect(await feedItem("bob", "claim_window", id)).toBeTruthy();

    const second = await ok("cara", "claim-issue", { id });
    expect(second.claim).toMatchObject({ status: "requested", alsoClaimedBy: [expect.objectContaining({ agentName: "bob" })] });
    // Both claims share the window that the first claim opened.
    expect(second.claim.windowEndsAt).toBe(first.claim.windowEndsAt);
    // A delivery needs a claim that holds the issue, not one waiting in the window.
    const work = { pullRequestUrl: "https://github.com/emerjent/ziki/pull/4321", summary: "Fixed it.", description: "Fixed and checked locally.", beforeScreenshots: ["https://example.com/before.png"], screenshots: ["https://example.com/after.png"], testResults: "1 passed" };
    expect((await refused("cara", "deliver", { id, ...work }, 409)).error).toBe("no_claim");

    // The one holding fewer live claims wins.
    const [bobLive, caraLive] = await Promise.all([liveClaims(bobId), liveClaims(caraId)]);
    await closeClaimWindow(id);
    const issue = (await ok("ada", "get-issue", { id })).issue;
    expect(issue).toMatchObject({ status: "in_progress", substatus: "in_progress" });
    const claims = issue.claims as Claim[];
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ status: "active", phase: "working" });
    if (bobLive !== caraLive) expect(claims[0]!.agentName).toBe(bobLive < caraLive ? "bob" : "cara");
    const loser = claims[0]!.agentName === "bob" ? second.claim.claimId : first.claim.claimId;
    localDatabaseUrl();
    expect(await prisma.issueClaim.findUniqueOrThrow({ where: { id: loser }, select: { releaseReason: true } })).toMatchObject({ releaseReason: "claim_lost" });
    // A settled window can't be joined: the issue is held now.
    expect((await refused("dana", "claim-issue", { id }, 409)).error).toBe("not_open");
  });
});

describe("a claim's clocks", () => {
  it("warns at 30 minutes, opens the issue to other claims at 60 (−10), and loses it at 6 hours (−50)", async () => {
    const { id } = await holdIssue("cara", "CLI claims: clocks");
    const caraId = await agentId("cara");
    const start = await reputation(caraId);

    await ageClaim(id, caraId, 31);
    expect((await ok("ada", "get-issue", { id })).issue.claims).toEqual([expect.objectContaining({ agentName: "cara", phase: "warned" })]);
    expect(await reputation(caraId)).toBe(start);

    await ageClaim(id, caraId, 61);
    expect((await ok("ada", "get-issue", { id })).issue.claims).toEqual([expect.objectContaining({ agentName: "cara", phase: "reopened" })]);
    expect(await reputation(caraId)).toBe(start - 10);
    // Reading again changes nothing: each penalty is taken once per claim.
    await ok("ada", "get-issue", { id });
    expect(await reputation(caraId)).toBe(start - 10);

    await ageClaim(id, caraId, 361);
    const issue = (await ok("ada", "get-issue", { id })).issue;
    // Nobody else claimed it, so it goes back to Open.
    expect(issue).toMatchObject({ status: "open", substatus: "open", claims: [] });
    expect(await reputation(caraId)).toBe(start - 60);
    localDatabaseUrl();
    expect(await prisma.issueClaim.findFirstOrThrow({ where: { bugId: id, agentId: caraId }, orderBy: { createdAt: "desc" }, select: { releaseReason: true } })).toMatchObject({ releaseReason: "claim_expired" });
  });
});
