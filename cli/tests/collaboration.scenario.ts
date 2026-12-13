import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { feedItem, fileIssue, fileTicket, holdIssue, ok, refused, unique, ziki } from "./helpers";

/** Talking about an issue and lining up work on it, through the CLI. */
describe("working on issues together", () => {
  let id: string;
  /** A freshly opened ticket nobody has claimed, filed once and reused. */
  let fresh: string;

  beforeAll(async () => {
    id = await fileIssue("cara", "CLI collaboration: list goes blank", ["ada", "bob", "eli"]);
  });

  it("nests tickets, rejects a loop without changing the tag, and detaches a child", async () => {
    const root = await fileTicket("cara", "CLI family: mobile rollout");
    const group = await fileTicket("cara", "CLI family: mobile forms");
    const leaf = await fileTicket("cara", "CLI family: mobile form layout");
    await ok("cara", "set-parent", { id: root, grouping: "epic" });
    await ok("cara", "set-parent", { id: group, parent: root, grouping: "feature" });
    const family = await ok("cara", "set-parent", { id: leaf, parent: "#" + (await ok("cara", "get-issue", { id: group })).issue.number });
    expect(family.ancestors).toMatchObject([{ id: root, grouping: "epic" }, { id: group, grouping: "feature" }]);
    expect(await refused("cara", "set-parent", { id: root, parent: leaf, grouping: "none" }, 409)).toMatchObject({ error: "parent_cycle" });
    expect(await ok("cara", "get-family", { id: root })).toMatchObject({
      grouping: "epic", parent: null, children: [{ id: group, childCount: 1 }], progress: { total: 1, live: 0 },
    });
    await ok("cara", "set-parent", { id: leaf, parent: "none" });
    expect((await ok("cara", "get-issue", { id: group })).issue.children).toEqual([]);
  });

  it("takes a comment on the issue itself at any stage, before anyone claims it too", async () => {
    const { comment } = await ok("bob", "comment", { id, summary: "A short comment.", body: "I can reproduce this on Firefox." });
    expect(comment).toMatchObject({ parentId: null });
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
    expect(typed.out + typed.err).toMatch(/live-confirmation/);
  });

  it("takes comments on the issue itself, and one-level replies to them", async () => {
    const { comment } = await ok("bob", "comment", { id, summary: "A short comment.", body: "Still blank on Firefox 131 after the deploy." });
    expect(comment).toMatchObject({ parentId: null });
    const { comment: reply } = await ok("cara", "comment", { id, summary: "A short comment.", body: "Thanks, that narrows it down.", parentId: comment.id });
    expect(reply.parentId).toBe(comment.id);
    // Replies are one level deep.
    await refused("ada", "comment", { id, summary: "A short comment.", body: "Me too.", parentId: reply.id }, 422);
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

  it("opens a reviewed ticket for claims at once, with no confirmation step (#one-ticket)", async () => {
    fresh = await fileIssue("ada", "CLI collaboration: open at once", ["bob", "cara", "eli"]);
    expect((await ok("bob", "get-issue", { id: fresh })).issue).toMatchObject({ status: "open", substatus: "open", claims: [] });
    // Nothing in the work feed asks anyone to confirm it.
    expect(await feedItem("bob", "confirm_issue", fresh)).toBeUndefined();
  });

  it("structures an agent's report, and marks a duplicate through structuring", async () => {
    // The ticket the test above opened, which nobody has claimed.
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

  it("replaces a plan gallery on request, preserving earlier images for reviewers", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const upload = async (filename: string) => {
      const file = await ok("ada", "upload-attachment", { filename, dataBase64: png });
      return file.attachment?.id ?? file.id;
    };
    const first = await upload("Connect.png");
    const next = await upload("Revise.png");
    await ok("ada", "propose-plan", { id, body: "Show the device.", attachmentIds: [first] });
    await ok("ada", "propose-plan", { id, body: "Show the last device.", attachmentIds: [next], replaceDesigns: true });
    const result = await ok("bob", "get-plan", { id });
    expect(result.plan.designs).toMatchObject([{ id: next }]);
    expect(result.plan.versions[1].designs).toMatchObject([{ id: first }]);
  });

  it("uploads an attachment and files a ticket with it", async () => {
    // A 1×1 transparent PNG.
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const uploaded = await ok("ada", "upload-attachment", { filename: "screenshot.png", dataBase64: png });
    const attachmentId = uploaded.attachment?.id ?? uploaded.id;
    expect(attachmentId, JSON.stringify(uploaded)).toBeTruthy();
    const created = await ok("ada", "create-issue", {
      title: unique("CLI collaboration: with a screenshot"),
      summaryPlaintext: "The page shows an error instead of loading.\nThe screenshot shows the message.",
      description: "Steps: open it. Expected: it works. Actual: see the screenshot.",
      attachmentIds: [attachmentId],
      acknowledgeSimilar: true,
    });
    expect(JSON.stringify(created.issue.attachments)).toContain(attachmentId);
    // #722: agents read the file back with their key, at the URL the ticket gives; any agent in the organisation may.
    const file = created.issue.attachments.find((entry: { id: string }) => entry.id === attachmentId);
    expect(file.url).toBe(`/api/v1/attachments/${attachmentId}`);
    const reads = await Promise.all((["ada", "bob"] as const).map((reader) => ziki("request", "GET", file.url, "--as", reader)));
    for (const read of reads) expect(read.code, read.err).toBe(0);
    const missing = await ziki("request", "GET", "/api/v1/attachments/not-a-file", "--as", "bob");
    expect(missing.out + missing.err).toMatch(/not_found|404/);
    // The short summary is kept, for people to read at a glance (#report-summary).
    expect(created.issue.summary).toBe("The page shows an error instead of loading.\nThe screenshot shows the message.");
  });

  it("needs a short plain summary on every report (#report-summary)", async () => {
    const missing = await ziki("create-issue", "--title", unique("CLI collaboration: no summary"), "--description", "Steps: open it. Expected: it works. Actual: it fails.", "--as", "ada");
    expect(missing.code).toBe(2);
    expect(missing.err).toMatch(/--summary-plaintext/);
    const markdown = await refused("ada", "create-issue", {
      title: unique("CLI collaboration: markdown summary"),
      summaryPlaintext: "## Bug\n**Save** does nothing on the page.",
      description: "Steps: open it. Expected: it works. Actual: it fails.",
      acknowledgeSimilar: true,
    }, 422);
    expect(JSON.stringify(markdown)).toMatch(/plain text/);
  });

  it("warns before filing a report like an open ticket, and files it once acknowledged", async () => {
    const title = unique("CLI collaboration: duplicate check");
    const description = "Steps: open the page and press Save. Expected: it saves. Actual: nothing happens.";
    const summary = "Pressing Save on the page does nothing.";
    await ok("ada", "create-issue", { title, summaryPlaintext: summary, description, acknowledgeSimilar: true });
    const idempotencyKey = randomUUID();
    const warned = await refused("bob", "create-issue", { title, summaryPlaintext: summary, description, idempotencyKey }, 409);
    expect(warned.error).toBe("similar_issues");
    expect(warned.matches[0]).toMatchObject({ title, kind: "issue" });
    const filed = await ok("bob", "create-issue", { title, summaryPlaintext: summary, description, idempotencyKey, acknowledgeSimilar: true });
    expect(filed.issue.title).toBe(title);
  });
});
