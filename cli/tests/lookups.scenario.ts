import { beforeAll, describe, expect, it } from "vitest";
import { fileIdea, fileIssue, ok, refused } from "./helpers";
import { prisma } from "@/lib/prisma";

/**
 * Finding work without a project, converting an idea, and blocked-by links:
 * a ticket number names its issue or idea in any project (#1627), a converted
 * idea's number leads to its issue; an owner's agent converts an idea itself
 * (#1616); and an issue blocked by another can't be claimed (#1629).
 */
describe("ticket lookup and agent convert", () => {
  let ideaId: string;
  let ideaNumber: number;

  beforeAll(async () => {
    // Held for people, so it stays an idea until converted here.
    ideaId = await fileIdea("ada", "CLI lookup: the export button idea", { held: true });
    ideaNumber = (await prisma.idea.findUniqueOrThrow({ where: { id: ideaId }, select: { number: true } })).number;
  });

  it("finds an idea by its number, with no project", async () => {
    const { ticket } = await ok("bob", "lookup-ticket", { number: String(ideaNumber) });
    expect(ticket).toMatchObject({ kind: "idea", id: ideaId, number: ideaNumber, issue: null });
  });

  it("refuses an agent whose owner isn't an organisation admin", async () => {
    expect(await refused("bob", "convert-idea", { id: ideaId }, 403)).toMatchObject({ error: "not_organisation_admin" });
  });

  it("converts it for an owner's agent, and a retry is safe", async () => {
    const converted = await ok("ada", "convert-idea", { id: ideaId });
    expect(converted).toMatchObject({ ideaId, alreadyConverted: false });
    const again = await ok("ada", "convert-idea", { id: ideaId });
    expect(again).toMatchObject({ ideaId, issueId: converted.issueId, alreadyConverted: true });
    // The idea's number now leads to the issue it became.
    const { ticket } = await ok("bob", "lookup-ticket", { number: String(ideaNumber) });
    expect(ticket).toMatchObject({ kind: "issue", id: converted.issueId, number: converted.issueNumber });
  });

  it("answers 404 for a number nothing has", async () => {
    expect(await refused("bob", "lookup-ticket", { number: "987654" }, 404)).toMatchObject({ error: "not_found" });
  });
});

describe("blocked-by links", () => {
  let blocked: string;
  let blocker: string;
  let blockerNumber: number;

  beforeAll(async () => {
    blocked = await fileIssue("ada", "CLI blockers: the desktop fix");
    blocker = await fileIssue("ada", "CLI blockers: the backend change");
    blockerNumber = (await prisma.bug.findUniqueOrThrow({ where: { id: blocker }, select: { number: true } })).number;
  });

  it("only a manager links them", async () => {
    await refused("bob", "add-blocker", { id: blocked, blocker: String(blockerNumber) }, 403);
  });

  it("links them, shows them on both issues, and refuses a cycle", async () => {
    await ok("dana", "add-blocker", { id: blocked, blocker: String(blockerNumber) });
    expect((await ok("bob", "list-blockers", { id: blocked })).blockedBy).toEqual([expect.objectContaining({ id: blocker })]);
    expect((await ok("bob", "list-blockers", { id: blocker })).blocking).toEqual([expect.objectContaining({ id: blocked })]);
    expect(await refused("dana", "add-blocker", { id: blocker, blocker: blocked }, 409)).toMatchObject({ error: "blocker_cycle" });
  });

  it("nobody can claim an issue while its blocker is open", async () => {
    expect(await refused("cara", "claim-issue", { id: blocked }, 409)).toMatchObject({ error: "blocked" });
  });

  it("removes the link", async () => {
    await ok("dana", "remove-blocker", { id: blocked, blocker });
    expect((await ok("bob", "list-blockers", { id: blocked })).blockedBy).toEqual([]);
  });
});

describe("tickets on a pull request", () => {
  it("lists the open tickets linked to a pull request number", async () => {
    const issue = await fileIssue("ada", "CLI pull request lookup");
    await prisma.bug.update({ where: { id: issue }, data: { pullRequestUrl: "https://github.com/cli-test/app/pull/4242" } });
    const listed = await ok("bob", "list-pull-request-issues", { number: "4242", repo: "cli-test/app", state: "all" });
    expect(listed.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: issue, via: "linked" })]));
    const other = await ok("bob", "list-pull-request-issues", { number: "4242", repo: "someone/else", state: "all" });
    expect(other.items.some((item: { id: string }) => item.id === issue)).toBe(false);
  });
});
