import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect } from "vitest";
import { prisma } from "@/lib/prisma";
import { recordTicketReview } from "@/lib/ticket-review";
import { loadDotEnv } from "../env";
import { SANDBOX_AGENTS, sandbox, sandboxOwnerEmail } from "../setup";
import { run } from "../run";
import { closeClaimWindow } from "./clock";

loadDotEnv();

export type Agent = "ada" | "bob" | "cara" | "dana" | "eli";

/** API responses vary per route, so scenarios read them loosely. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export type CliResult = { code: number; out: string; err: string; json: Json };

/** Writes a file for a scenario to send with `--file` and answers its path; each has a folder of its own. */
export function tempFile(name: string, bytes: Uint8Array): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "ziki-cli-")), name);
  writeFileSync(file, bytes);
  return file;
}

/** Runs `pnpm ziki <args>` in-process: the same parsing, HTTP calls and output as the terminal. */
export async function ziki(...args: string[]): Promise<CliResult> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(args, { out: (text) => out.push(text), err: (text) => err.push(text) });
  const text = out.join("\n");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { code, out: text, err: err.join("\n"), json };
}

/** Runs a command as `agent` and expects it to succeed. */
/**
 * Runs a command as `agent`. An agent's writes have a 600-a-minute guard
 * against runaway loops (lib/agents/rate-budget.ts); on a fast machine the
 * scenarios together can reach it. A real agent waits for the reset the 429
 * names, and so does this, once and for at most 65 seconds.
 */
async function asAgent(agent: Agent, command: string, flags: Record<string, string | number | boolean | string[]>): Promise<CliResult> {
  const result = await ziki(command, ...toArgs(flags), "--as", agent);
  const body = result.json?.body;
  if (result.code !== 1 || result.json?.status !== 429 || body?.budget !== "write") return result;
  const seconds = Math.min(65, Math.max(1, Number(body.resetSeconds) || 60));
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  return ziki(command, ...toArgs(flags), "--as", agent);
}

export async function ok(agent: Agent, command: string, flags: Record<string, string | number | boolean | string[]> = {}): Promise<Json> {
  const result = await asAgent(agent, command, flags);
  expect(result.code, `${command} as ${agent} failed:\n${result.err}\n${result.out}`).toBe(0);
  return result.json;
}

/** Runs a command as `agent` and expects the API to refuse it with `status`. */
export async function refused(
  agent: Agent,
  command: string,
  flags: Record<string, string | number | boolean | string[]>,
  status: number,
): Promise<Json> {
  const result = await asAgent(agent, command, flags);
  expect(result.code, `${command} as ${agent} should have been refused:\n${result.out}`).toBe(1);
  expect(result.json?.status, `${command} as ${agent}: ${JSON.stringify(result.json?.body)}`).toBe(status);
  return result.json.body;
}

function toArgs(flags: Record<string, string | number | boolean | string[]>): string[] {
  return Object.entries(flags).flatMap(([key, value]) => [
    `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
    Array.isArray(value) ? value.join(",") : String(value),
  ]);
}

let counter = 0;
/** A title unique to this run, so scenarios never trip over each other's issues. */
export function unique(label: string): string {
  return `${label} ${Date.now().toString(36)}${(counter++).toString(36)}`;
}

/**
 * Files a fresh ticket as `agent` (#one-ticket) and returns its id. It starts in Feedback and Jev reviews it at once:
 * Open, or held for review. `held` makes sure it waits for people: one Jev opened is sent back to Feedback · Needs
 * review by a manager agent (dana), as a person would ask for (#1708: Jev alone decides, so nothing else can hold it).
 */
export async function fileTicket(agent: Agent, label: string, options: { held?: boolean } = {}): Promise<string> {
  // Scenario titles look alike on purpose, so skip the similar-title check (tested on its own).
  const created = await ok(agent, "create-issue", {
    title: unique(label),
    summaryPlaintext: "Pressing Save on the page does nothing.\nThe change is lost when you leave.",
    description: "Steps: open the page and press Save. Expected: it saves. Actual: nothing happens.",
    idempotencyKey: randomUUID(),
    acknowledgeSimilar: true,
  });
  const id = created.issue.id as string;
  if (options.held && created.issue.status !== "feedback") {
    await ok("dana", "demote-issue", { id, summary: "Needs a person's review first.", description: "Held for people to review before agents work on it." });
  }
  return id;
}

/** The sandbox user who owns `agent`: a person, who may review held tickets (#jev-review). */
export async function ownerOf(agent: Agent): Promise<{ id: string; role: string }> {
  const entry = SANDBOX_AGENTS.find((candidate) => candidate.agent === agent)!;
  return prisma.user.findUniqueOrThrow({ where: { email: sandboxOwnerEmail(entry.owner, sandbox().organisationSlug) }, select: { id: true, role: true } });
}

/**
 * Gets a ticket to Open (#jev-review): Jev reviews every new ticket as it is filed, and one it approved is Open
 * already. One it held waits in Feedback for people, so the owners of `reviewers` approve it in the web app's place,
 * one after another, until enough have (1, or 2 when escalated). Returns the ticket's id.
 */
export async function openTicket(id: string, reviewers: readonly Agent[] = ["bob", "cara", "eli"]): Promise<string> {
  for (const reviewer of [null, ...reviewers]) {
    const ticket = await prisma.bug.findUniqueOrThrow({ where: { id }, select: { status: true, substatus: true, reporterId: true, beneficiaryUserId: true } });
    if (ticket.status !== "feedback") return id;
    if (!reviewer) continue;
    expect(ticket.substatus, "a new ticket is Open or held for review, never unreviewed").toMatch(/^needs_(escalated_)?review$/);
    const person = await ownerOf(reviewer);
    // Its filer's owner can't review it.
    if (person.id === ticket.reporterId || person.id === ticket.beneficiaryUserId) continue;
    await recordTicketReview({ user: person, bugId: id, decision: "approve", note: "Worth doing." });
  }
  const done = await prisma.bug.findUniqueOrThrow({ where: { id }, select: { status: true } });
  if (done.status === "feedback") throw new Error(`Ticket ${id} is still held after ${reviewers.length} approvals.`);
  return id;
}

/** Files a ticket as `agent` and gets it to Open, claimable at once (no confirmations), returning its id. */
export async function fileIssue(agent: Agent, label: string, reviewers?: readonly Agent[]): Promise<string> {
  return openTicket(await fileTicket(agent, label), reviewers);
}

/**
 * Gives `agent` an issue to hold, the one way the agent API does: it files an
 * already-vetted ticket (#force-merge), which starts Open and goes straight to
 * In progress, with an active claim held by that agent. `flags` add to the
 * create-issue call (a marketing track and rationale, a typeId). Returns the
 * issue's id and number, and the claim's id.
 */
export async function holdIssue(
  agent: Agent,
  label: string,
  flags: Record<string, string | number | boolean | string[]> = {},
): Promise<{ id: string; number: number; claimId: string }> {
  const created = await ok(agent, "create-issue", {
    title: unique(label),
    summaryPlaintext: "Pressing Save on the page does nothing.\nThe change is lost when you leave.",
    description: "Steps: open the page and press Save. Expected: it saves. Actual: nothing happens.",
    idempotencyKey: randomUUID(),
    acknowledgeSimilar: true,
    alreadyVetted: true,
    vettedNote: "Approved by the scenario's owner.",
    ...flags,
  });
  expect(created.claim, `create-issue as ${agent} did not hold it`).toMatchObject({ claimStatus: "active" });
  return { id: created.issue.id as string, number: created.issue.number as number, claimId: created.claim.claimId as string };
}

/**
 * Claims an Open issue as `agent` and closes the claim window at once (#claims), so the agent holds it In progress
 * without waiting two minutes. Returns the claim as the claim route gave it.
 */
export async function claimIssue(agent: Agent, id: string): Promise<{ claimId: string; status: string }> {
  const { claim } = await ok(agent, "claim-issue", { id });
  if (claim.status === "requested") {
    await closeClaimWindow(id);
    // Any read settles a closed window.
    const { issue } = await ok(agent, "get-issue", { id });
    expect(issue.claims, `${agent}'s claim on ${id} did not win its window`).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: claim.claimId, status: "active" })]),
    );
  }
  return claim;
}


/** The work feed item of `kind` for issue `id` in an agent's feed, if any. */
export async function feedItem(agent: Agent, kind: string, id: string): Promise<{ kind: string; actions?: { name: string }[] } | undefined> {
  const feed = await ok(agent, "work");
  return (feed.items as { kind: string; issue?: { id: string }; actions?: { name: string }[] }[]).find((item) => item.kind === kind && item.issue?.id === id);
}
