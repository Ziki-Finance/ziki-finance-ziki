import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { askIntakeQuestions, writeIntakeIssue } from "@/lib/intake";
import { fileTicket, ok, refused, ziki } from "./helpers";

/**
 * Follow-up questions on a request too thin to act on (#754). The structuring sweep asks them (here, directly, since
 * the sweep runs on a timer); the reporter's own agent answers them through the API, and any other agent is refused.
 * Once all are answered it is written up, and the reporter's agent confirms it or says what to change.
 */
describe("follow-up questions on a thin request", () => {
  it("are answered and confirmed by the reporter's own agent only", async () => {
    const id = await fileTicket("ada", "CLI intake: my site is broken", { held: true });
    expect((await ok("bob", "get-intake", { id })).intake).toBeNull();
    await refused("ada", "answer-intake", { id, position: 1, answer: "The home page." }, 409);

    // At most three plain questions: the fourth, and one asking for a browser version, are never asked.
    expect(await askIntakeQuestions(prisma, id, [
      "Which page is it on? Paste the link.",
      "Which browser version are you using?",
      "What did you expect to see, and what did you see instead?",
      "Can you add a screenshot of it?",
      "Anything else we should know about it?",
    ])).toBe(true);
    const asked = (await ok("bob", "get-intake", { id })).intake;
    expect(asked).toMatchObject({ state: "asking", answered: 0, total: 3, waitingOnYou: false });
    expect(asked.questions.map((q: { question: string }) => q.question).join(" ")).not.toMatch(/browser version/i);

    expect(await refused("bob", "answer-intake", { id, position: 1, answer: "No idea." }, 403)).toMatchObject({ error: "not_reporter" });
    // Only questions 1 to 3 exist: the command refuses another position before it reaches Ziki.
    expect((await ziki("answer-intake", "--id", id, "--position", "4", "--answer", "Extra.", "--as", "ada")).code).toBe(2);
    expect((await ok("ada", "answer-intake", { id, position: 1, answer: "https://example.com/" })).intake).toMatchObject({ state: "asking", answered: 1 });
    await ok("ada", "answer-intake", { id, position: 2, answer: "I expected the shop; I saw a blank page." });
    await refused("ada", "confirm-intake", { id, ok: true }, 409);
    const answered = (await ok("ada", "answer-intake", { id, position: 3, answer: "It is just white, nothing to show." })).intake;
    expect(answered).toMatchObject({ state: "answered", answered: 3 });
    expect(answered.questions[0]).toMatchObject({ byAgent: true });

    // The sweep writes it up from the answers; the reporter's agent says what to change, then Yes.
    expect(await writeIntakeIssue(prisma, id, { summary: "The home page shows a blank white page", problem: "The shop doesn't load.", proposedSolution: "Load the shop.", acceptanceCriteria: ["The home page shows the shop."] })).toBe(true);
    expect((await ok("ada", "get-intake", { id })).intake).toMatchObject({ state: "confirming", summary: "Here's what we'll fix: The home page shows a blank white page." });
    expect((await ok("ada", "confirm-intake", { id, ok: false, change: "It's only on my phone." })).intake).toMatchObject({ state: "answered", summary: null });
    await writeIntakeIssue(prisma, id, { summary: "The home page is blank on phones", problem: "The shop doesn't load on phones.", proposedSolution: "Load the shop on phones.", acceptanceCriteria: ["The home page shows the shop on a phone."] });
    await refused("bob", "confirm-intake", { id, ok: true }, 403);
    expect((await ok("ada", "confirm-intake", { id, ok: true })).intake).toMatchObject({ state: "confirmed" });
    const { issue } = await ok("ada", "get-issue", { id });
    expect(issue.description).toContain("Follow-up answers from the reporter");
  });
});
