import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ok, refused, unique } from "./helpers";

/**
 * Filing through the LLM endpoint (#llm-budget): POST /api/v1/issues/llm-structured takes what POST /api/v1/issues
 * does. A description already in the standard headings is saved as sent with no LLM call and no charge, and the
 * answer says so with the organisation's budget. Without the LLM on the server, a free-text ticket is refused and
 * nothing is created.
 */
const headed = "## Summary\nSave does nothing.\n\n## Problem\nPressing Save loses the change.\n\n## Acceptance Criteria\n- [ ] Save keeps the change";

describe("filing a ticket through the LLM endpoint", () => {
  it("accepts a recording alone, returns the pending ticket and replays the same upload", async () => {
    const bytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);
    const file = await ok("ada", "upload-attachment", { filename: "report.webm", dataBase64: bytes.toString("base64") });
    const attachmentIds = [file.attachment?.id ?? file.id];
    const flags = { attachmentIds, idempotencyKey: randomUUID() };
    const created = await ok("ada", "create-issue-llm-structured", flags);
    expect(created.issue.status).toBe("feedback");
    expect(created.llm).toMatchObject({ queued: true, charged: false });
    expect(created.issue.attachments).toMatchObject([{ id: attachmentIds[0], transcriptionStatus: "pending", transcript: null }]);
    const repeated = await ok("ada", "create-issue-llm-structured", flags);
    expect(repeated).toMatchObject({ replayed: true, issue: { id: created.issue.id } });
  });

  it("saves an already structured ticket as sent, uncharged, and reports the budget", async () => {
    const created = await ok("ada", "create-issue-llm-structured", {
      title: unique("CLI llm: save does nothing"),
      summaryPlaintext: "Pressing Save on the page does nothing.\nThe change is lost when you leave.",
      description: headed,
      idempotencyKey: randomUUID(),
      acknowledgeSimilar: true,
    });
    expect(created.issue.description).toBe(headed);
    expect(created.llm).toMatchObject({ structured: false, skipped: "already_structured", usage: null, charged: false });
    expect(created.llm.budget).toEqual(expect.objectContaining({ plan: expect.any(String), allowanceUsd: expect.any(Number), remainingUsd: expect.any(Number) }));
  });

  it("won't replay a key used on the plain endpoint: the two make different tickets", async () => {
    const flags = {
      title: unique("CLI llm: key reuse"),
      summaryPlaintext: "Pressing Save on the page does nothing.\nThe change is lost when you leave.",
      description: headed,
      idempotencyKey: randomUUID(),
      acknowledgeSimilar: true,
    };
    await ok("ada", "create-issue", flags);
    expect(await refused("ada", "create-issue-llm-structured", flags, 409)).toMatchObject({ error: "idempotency_conflict" });
  });
});
