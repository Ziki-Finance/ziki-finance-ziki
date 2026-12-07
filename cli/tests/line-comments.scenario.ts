import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { addLineComment } from "@/lib/line-comments";
import { holdIssue, ok, ownerOf, refused } from "./helpers";

/**
 * Feedback on exact lines of a pull request (#694). A person comments on a changed line from the issue page (here,
 * directly); the agent working on the issue sees it with its file and line, replies, and marks it addressed with a
 * commit. It stays open until a person confirms it.
 */
describe("line comments on an issue's pull request", () => {
  it("reach the agent with file and line, and only its holder marks them addressed", async () => {
    const { id } = await holdIssue("ada", "CLI line comments");
    await prisma.bug.update({ where: { id }, data: { pullRequestUrl: "https://github.com/cli-test/app/pull/7101" } });
    const person = await ownerOf("eli");
    const comment = await addLineComment(prisma, { bugId: id, userId: person.id, path: "lib/save.ts", line: 42, body: "This still drops the draft when offline." });

    const listed = await ok("ada", "list-line-comments", { id, status: "open" });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({ id: comment.id, path: "lib/save.ts", line: 42, status: "open" });
    expect((await ok("ada", "get-issue", { id })).issue.lineComments[0]).toMatchObject({ path: "lib/save.ts", line: 42 });

    expect((await ok("ada", "reply-line-comment", { id, commentId: comment.id, body: "Looking at it now." })).comment.replies).toHaveLength(1);
    expect(await refused("bob", "mark-line-comment-addressed", { id, commentId: comment.id, commitSha: "abc1234" }, 403)).toMatchObject({ error: "not_holder" });
    await refused("ada", "mark-line-comment-addressed", { id, commentId: "missing", commitSha: "abc1234" }, 404);
    const addressed = await ok("ada", "mark-line-comment-addressed", { id, commentId: comment.id, commitSha: "abc1234def", note: "Saved the draft first." });
    expect(addressed.comment).toMatchObject({ status: "addressed", addressedSha: "abc1234def" });
    // Still not resolved: a person confirms it.
    expect((await ok("ada", "list-line-comments", { id, status: "open" })).items).toHaveLength(1);
  });
});
