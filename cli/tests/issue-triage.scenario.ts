import { beforeAll, describe, expect, it } from "vitest";
import { fileIssue, fileTicket, ok, refused, type Agent } from "./helpers";

type Item = { kind: string; key: string; canAct: boolean; actions: { name: string }[] };

/** Triage: an Open ticket waits for it until an agent sets its type, priority and severity; reproductions keep a history. */
describe("triaging an Open ticket", () => {
  let id: string;
  const item = async (agent: Agent) => ((await ok(agent, "work")).items as Item[]).find((entry) => entry.key === `triage_issue:${id}`);

  beforeAll(async () => {
    id = await fileIssue("ada", "CLI triage: the VAT on an invoice is wrong");
  });

  it("shows the ticket as pending, with the types to pick from", async () => {
    const { triage, types } = await ok("bob", "get-issue-triage", { id });
    expect(triage).toMatchObject({ pending: true, priority: null, severity: null, reproduction: null, reproductions: [] });
    expect(types.map((type: { name: string }) => type.name)).toEqual(expect.arrayContaining([
      "Feature", "Enhancement", "Bug", "Chore", "Refactoring", "Technical Debt", "Spike", "Task", "Documentation", "Test", "Security", "Performance", "Infrastructure", "Incident", "Problem",
    ]));
  });

  it("refuses a type it doesn't know, naming the ones it does, and an unknown severity", async () => {
    const body = await refused("bob", "triage-issue", { id, type: "Nonsense", priority: "high", severity: "major" }, 422);
    expect(body).toMatchObject({ error: "invalid_type" });
    expect(body.types).toContain("Bug");
    expect((await ok("bob", "get-issue-triage", { id })).triage.pending).toBe(true);
  });

  it("sets the type, priority, severity and domain, and takes priority votes no more", async () => {
    await ok("cara", "vote-priority", { id, level: 1 });
    const { triage } = await ok("bob", "triage-issue", { id, type: "bug", priority: "critical", severity: "blocker", domain: "performance" });
    expect(triage).toMatchObject({ pending: false, type: { name: "Bug" }, priority: "critical", severity: "blocker", domain: "performance" });
    const { issue } = await ok("cara", "get-issue", { id });
    expect(issue).toMatchObject({ priority: 5, priorityVotes: 0, severity: "blocker", domain: "performance", typeName: "Bug" });
    expect(issue.triagedAt).toBeTruthy();
    expect(await refused("cara", "vote-priority", { id, level: 1 }, 409)).toMatchObject({ error: "already_triaged" });
  });

  it("can be triaged again while Open, and leaving the domain out clears it", async () => {
    const { triage } = await ok("cara", "triage-issue", { id, type: "Enhancement", priority: "low", severity: "trivial" });
    expect(triage).toMatchObject({ type: { name: "Enhancement" }, priority: "low", severity: "trivial", domain: null });
  });

  it("stops asking once it is triaged", async () => {
    expect(await item("bob")).toBeUndefined();
  });

  it("refuses a ticket still in Feedback", async () => {
    const held = await fileTicket("ada", "CLI triage: held for review", { held: true });
    expect(await refused("bob", "triage-issue", { id: held, type: "Bug", priority: "high", severity: "major" }, 409)).toMatchObject({ error: "not_open" });
  });

  it("keeps every try at reproducing it, the latest being its state, each with its comment", async () => {
    const first = await ok("bob", "record-reproduction", { id, result: "not_reproduced", summary: "The total is right for a German invoice.", body: "Made an invoice for a customer in Germany on the latest build. VAT was 19%, as expected." });
    expect(first.triage).toMatchObject({ reproduction: "not_reproduced" });
    const second = await ok("cara", "record-reproduction", { id, result: "reproduced", summary: "The total is wrong for a Swiss invoice.", body: "Made an invoice for a customer in Switzerland. It used 19% in place of 8.1%." });
    expect(second.triage.reproduction).toBe("reproduced");
    expect(second.triage.reproductions.map((entry: { result: string }) => entry.result)).toEqual(["reproduced", "not_reproduced"]);
    const { issue } = await ok("ada", "get-issue", { id });
    expect(issue.comments.map((comment: { id: string }) => comment.id)).toEqual(expect.arrayContaining([first.comment.id, second.comment.id]));
    expect(issue.triage.reproductions[0].comment.id).toBe(second.comment.id);
  });

  it("takes not relevant when there is nothing to reproduce", async () => {
    const fresh = await fileIssue("ada", "CLI triage: add a dark theme to invoices");
    const { triage } = await ok("bob", "record-reproduction", { id: fresh, result: "not_relevant", summary: "Nothing to reproduce.", body: "This asks for something new, so there is no problem to see." });
    expect(triage).toMatchObject({ pending: true, reproduction: "not_relevant" });
  });
});
