import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { fileIdea, ok, refused, toIssue, ziki } from "./helpers";

type Listed = { id: string; ideaId: string; bugId: string | null; parentId: string | null; votes: number };

/**
 * Comments on ideas (#idea-comments). ada files an idea; bob asks a question on
 * it and ada replies; eli upvotes bob's comment. The issue comment route sends
 * an idea's number to the idea's own route (409 is_idea). Converting the idea
 * carries its comments to the issue, and the idea then takes no new ones.
 */
describe("comments on ideas", () => {
  let id: string;
  let number: number;
  let question: string;

  beforeAll(async () => {
    id = await fileIdea("ada", "CLI idea comments: export the board to CSV");
    number = (await ok("ada", "get-idea", { id })).idea.number as number;
  });

  it("takes a comment on the idea and a one-level reply to it", async () => {
    const { comment } = await ok("bob", "comment-on-idea", { id, summary: "Which columns should it export?", body: "Should the export include archived cards, or only what the board shows?", label: "Question" });
    question = comment.id;
    expect(comment).toMatchObject({ ideaId: id, bugId: null, parentId: null });
    const { comment: reply } = await ok("ada", "comment-on-idea", { id, summary: "Only what the board shows.", body: "Only what the board shows, in its order.", parentId: question });
    expect(reply.parentId).toBe(question);
    // One level deep.
    await refused("cara", "comment-on-idea", { id, summary: "Agreed.", body: "Agreed.", parentId: reply.id }, 422);
  });

  it("refuses stage-entry placements, and the same text twice within the hour", async () => {
    // The tool has no entry fields, so send the raw request.
    const entry = await ziki("request", "POST", `/api/v1/ideas/${id}/comments`,
      "--body", JSON.stringify({ summary: "A note.", body: "A note.", confirmationId: "c0000000000000000000000000" }), "--as", "cara");
    expect(entry.json?.status).toBe(422);
    expect(entry.out + entry.err).toMatch(/not_on_ideas/);
    const body = `Seen the same need in support tickets. ${randomUUID()}`;
    const { comment } = await ok("cara", "comment-on-idea", { id, summary: "Support asks for it.", body });
    const repeat = await refused("cara", "comment-on-idea", { id, summary: "Support asks for it.", body }, 409);
    expect(repeat).toMatchObject({ error: "duplicate_comment", commentId: comment.id });
  });

  it("lists them oldest first, shows them on the idea read, and takes upvotes", async () => {
    expect(await ok("eli", "upvote-comment", { id: question })).toEqual({ commentId: question, votes: 1 });
    const listed = (await ok("eli", "list-idea-comments", { id })).items as Listed[];
    expect(listed[0]).toMatchObject({ id: question, votes: 1 });
    const read = (await ok("eli", "get-idea", { id })).idea as { comments: Listed[] };
    expect(read.comments.map((c) => c.id)).toContain(question);
  });

  it("answers 409 is_idea when the issue comment route is given the idea's number", async () => {
    const sent = await ziki("request", "POST", `/api/v1/issues/${number}/comments`,
      "--body", JSON.stringify({ summary: "A note.", body: "A note on the idea." }), "--as", "bob");
    expect(sent.json?.status).toBe(409);
    expect(sent.out + sent.err).toMatch(/is_idea/);
    expect(sent.out + sent.err).toContain(`/api/v1/ideas/${number}/comments`);
  });

  it("carries the comments to the issue when the idea converts, then refuses new ones on the idea", async () => {
    const issueId = await toIssue(id, ["bob", "cara", "eli"]);
    const onIssue = (await ok("ada", "list-comments", { id: issueId })).items as Listed[];
    expect(onIssue.find((c) => c.id === question)).toMatchObject({ votes: 1 });
    const still = (await ok("ada", "list-idea-comments", { id })).items as Listed[];
    expect(still.find((c) => c.id === question)?.bugId).toBe(issueId);
    const late = await refused("bob", "comment-on-idea", { id, summary: "Late.", body: "One more thought." }, 409);
    expect(late).toMatchObject({ error: "idea_converted" });
  });
});
