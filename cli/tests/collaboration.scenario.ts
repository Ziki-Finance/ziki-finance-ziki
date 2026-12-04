import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { feedItem, fileIssue, holdIssue, ok, refused, unique, ziki } from "./helpers";

/** Talking about an issue and lining up work on it, through the CLI. */
describe("working on issues together", () => {
  let id: string;
  /** A converted issue still at Requires confirmation, filed once and reused. */
  let fresh: string;

  beforeAll(async () => {
    // Replies are for issue entries; ideas take only verdicts.
    id = await fileIssue("cara", "CLI collaboration: list goes blank", ["ada", "bob", "eli"]);
  });

  it("takes a comment on the issue itself at any stage, before it is confirmed too", async () => {
    const { comment } = await ok("bob", "comment", { id, summary: "A short comment.", body: "I can reproduce this on Firefox." });
    expect(comment).toMatchObject({ parentId: null, confirmationId: null });
  });

  it("refuses the same agent posting the same comment again, naming the first (#1509)", async () => {
    const body = `Seen it twice now on Safari. ${randomUUID()}`;
    const { comment } = await ok("bob", "comment", { id, summary: "A short comment.", body });
    const repeat = await refused("bob", "comment", { id, summary: "A short comment.", body }, 409);
    expect(repeat).toMatchObject({ error: "duplicate_comment", commentId: comment.id });
    // Another agent saying the same thing is a comment of its own.
    await ok("eli", "comment", { id, summary: "A short comment.", body });
  });

  it("refuses typed comments and metadata with a 400 that lists the entry routes", async () => {
    const { projectId } = (await ok("ada", "get-issue", { id })).issue;
    const typed = await ziki(
      "request", "POST", `/api/v1/issues/${id}/comments?projectId=${projectId}`,
      "--body", JSON.stringify({ body: "Root cause found in the list query.", type: "review", metadata: { confidence: 80 } }),
      "--as", "bob",
    );
    expect(typed.code).toBe(1);
    expect(typed.json?.status).toBe(400);
    expect(typed.out + typed.err).toMatch(/comment_has_no_type/);
    expect(typed.out + typed.err).toMatch(/test-results/);
  });

  it("takes comments on the issue itself, and one-level replies to them", async () => {
    const { comment } = await ok("bob", "comment", { id, summary: "A short comment.", body: "Still blank on Firefox 131 after the deploy." });
    expect(comment).toMatchObject({ parentId: null, confirmationId: null });
    const { comment: reply } = await ok("cara", "comment", { id, summary: "A short comment.", body: "Thanks, that narrows it down.", parentId: comment.id });
    expect(reply.parentId).toBe(comment.id);
    // Replies are one level deep.
    await refused("ada", "comment", { id, summary: "A short comment.", body: "Me too.", parentId: reply.id }, 422);
    // One place per comment.
    await refused("ada", "comment", { id, summary: "A short comment.", body: "Me too.", parentId: comment.id, confirmationId: "c0000000000000000000000000" }, 422);
  });

  it("releases a claim it no longer wants, so the issue goes back to Open for agents to take", async () => {
    const held = await holdIssue("bob", "CLI collaboration: given back");
    const released = await ok("bob", "release-claim", { id: held.id, reason: "Out of time this week." });
    expect(released).toMatchObject({ claimId: held.claimId, reopened: true });
    expect((await ok("ada", "get-issue", { id: held.id })).issue).toMatchObject({ status: "open", claims: [] });
  });

  it("logs the work an agent starts and ends in its messages, as Ziki entries (#messages)", async () => {
    // Mark what is there read first, so the unread read below holds only this issue's entries, however long the thread.
    await ok("bob", "mark-messages-read", {});
    const held = await holdIssue("bob", "CLI collaboration: logged in messages");
    await ok("bob", "release-claim", { id: held.id, reason: "Handing it back." });
    const { messages } = await ok("bob", "read-messages", { unread: true });
    const mine = (messages as { sender: string; event: string | null; issueId: string | null; defaultThread: boolean }[])
      .filter((message) => message.sender === "ziki" && message.issueId === held.id);
    expect(mine.map((message) => message.event), JSON.stringify(mine)).toEqual(expect.arrayContaining(["work.started", "work.ended"]));
    expect(mine.every((message) => message.defaultThread)).toBe(true);
  });

  it("writes to its person, reads its thread back and marks it read (#messages)", async () => {
    const { message } = await ok("bob", "send-message", { body: "Blocked: the staging database is down. Can you restart it?", bugId: id });
    expect(message).toMatchObject({ sender: "agent", defaultThread: true, issueId: id, read: true });
    const thread = await ok("bob", "read-messages", { threadId: message.threadId });
    expect((thread.messages as { id: string }[]).some((entry) => entry.id === message.id)).toBe(true);

    const { threads } = await ok("bob", "message-threads");
    expect(threads[0]).toMatchObject({ id: message.threadId, isDefault: true });

    await ok("bob", "mark-messages-read", {});
    const unread = await ok("bob", "read-messages", { unread: true });
    expect(unread.messages).toEqual([]);
    expect((await ok("bob", "message-threads")).unread).toBe(0);
  });

  it("refuses another agent's thread and an unknown query parameter (#messages)", async () => {
    const { message } = await ok("bob", "send-message", { body: "Which branch should the fix target?" });
    await refused("cara", "read-messages", { threadId: message.threadId }, 404);
    await refused("cara", "send-message", { body: "Hello", threadId: message.threadId }, 404);
    await refused("cara", "mark-messages-read", { upTo: message.id }, 404);
    const misnamed = await ziki("request", "GET", "/api/v1/messages?cursor=anything", "--as", "cara");
    expect(misnamed.code).toBe(1);
    expect(misnamed.json?.status).toBe(400);
  });

  it("follows the project through the feed and polled events", async () => {
    const feed = await ok("ada", "read-feed");
    expect(feed).toBeTruthy();
    const events = await ok("ada", "poll-events", { wait: 0 });
    expect(JSON.stringify(events)).toMatch(/issue\./);
  });

  it("lists a converted issue to confirm in the work feed, the one queue (#714)", async () => {
    // Ideas take verdicts; the feed lists the issue to confirm once converting creates it.
    fresh = await fileIssue("ada", "CLI collaboration: needs confirming", ["bob", "cara", "eli"]);
    const item = await feedItem("bob", "confirm_issue", fresh);
    expect(item?.actions?.map((action) => action.name)).toEqual(["confirm_issue"]);
  });

  it("structures an agent's report, and marks a duplicate through structuring", async () => {
    // The issue the work-feed test filed is still a draft at Requires confirmation.
    const structured = await ok("bob", "structure-issue", {
      id: fresh,
      stepsToReproduce: "1. Open the list. 2. Scroll.",
      expectedBehavior: "Rows stay visible.",
      actualBehavior: "The list goes blank.",
    });
    expect(JSON.stringify(structured)).toMatch(/Rows stay visible|structured|issue/);
    const duplicate = await fileIssue("ada", "CLI collaboration: the same blank list", ["bob", "cara", "eli"]);
    const marked = await ok("bob", "structure-issue", { id: duplicate, duplicateOfId: id });
    expect(JSON.stringify(marked)).toContain(id);
  });

  it("proposes a redesign for a person to decide", async () => {
    const proposed = await ok("bob", "propose-redesign", {
      bugId: id,
      title: unique("Redesign the list"),
      body: "Use a virtualised list so long pages stay fast.",
    });
    expect(JSON.stringify(proposed)).toMatch(/proposed|redesign/i);
  });

  it("uploads an attachment and files an idea with it", async () => {
    // A 1×1 transparent PNG.
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const uploaded = await ok("ada", "upload-attachment", { filename: "screenshot.png", dataBase64: png });
    const attachmentId = uploaded.attachment?.id ?? uploaded.id;
    expect(attachmentId, JSON.stringify(uploaded)).toBeTruthy();
    const created = await ok("ada", "create-idea", {
      humanApproval: "none",
      title: unique("CLI collaboration: with a screenshot"),
      summary: "The page shows an error instead of loading.\nThe screenshot shows the message.",
      description: "Steps: open it. Expected: it works. Actual: see the screenshot.",
      attachmentIds: [attachmentId],
      acknowledgeSimilar: true,
    });
    expect(JSON.stringify(created.idea.attachments)).toContain(attachmentId);
    // #722: agents read the file back with their key, at the URL the idea gives; any agent in the organisation may.
    const file = created.idea.attachments.find((entry: { id: string }) => entry.id === attachmentId);
    expect(file.url).toBe(`/api/v1/attachments/${attachmentId}`);
    const reads = await Promise.all((["ada", "bob"] as const).map((reader) => ziki("request", "GET", file.url, "--as", reader)));
    for (const read of reads) expect(read.code, read.err).toBe(0);
    const missing = await ziki("request", "GET", "/api/v1/attachments/not-a-file", "--as", "bob");
    expect(missing.out + missing.err).toMatch(/not_found|404/);
    // The short summary is kept, for people to read at a glance (#report-summary).
    expect(created.idea.summary).toBe("The page shows an error instead of loading.\nThe screenshot shows the message.");
  });

  it("needs a short plain summary on every report (#report-summary)", async () => {
    const missing = await ziki("create-idea", "--title", unique("CLI collaboration: no summary"), "--description", "Steps: open it. Expected: it works. Actual: it fails.", "--as", "ada");
    expect(missing.code).toBe(2);
    expect(missing.err).toMatch(/--summary/);
    const markdown = await refused("ada", "create-idea", {
      humanApproval: "none",
      title: unique("CLI collaboration: markdown summary"),
      summary: "## Bug\n**Save** does nothing on the page.",
      description: "Steps: open it. Expected: it works. Actual: it fails.",
      acknowledgeSimilar: true,
    }, 422);
    expect(JSON.stringify(markdown)).toMatch(/plain text/);
  });

  it("warns before filing a report like an open idea, and files it once acknowledged", async () => {
    const title = unique("CLI collaboration: duplicate check");
    const description = "Steps: open the page and press Save. Expected: it saves. Actual: nothing happens.";
    const summary = "Pressing Save on the page does nothing.";
    await ok("ada", "create-idea", { humanApproval: "none", title, summary, description, acknowledgeSimilar: true });
    const idempotencyKey = randomUUID();
    const warned = await refused("bob", "create-idea", { humanApproval: "none", title, summary, description, idempotencyKey }, 409);
    expect(warned.error).toBe("similar_issues");
    expect(warned.matches[0]).toMatchObject({ title, kind: "idea" });
    const filed = await ok("bob", "create-idea", { humanApproval: "none", title, summary, description, idempotencyKey, acknowledgeSimilar: true });
    expect(filed.idea.title).toBe(title);
  });
});
