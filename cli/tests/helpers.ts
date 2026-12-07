import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { prisma } from "@/lib/prisma";
import { recordIdeaReview } from "@/lib/idea-review";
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

/** Files a fresh report as `agent`, which is always an idea, and returns the idea's id. `held` keeps it held for review. */
export async function fileIdea(agent: Agent, label: string, options: { held?: boolean } = {}): Promise<string> {
  // Scenario titles look alike on purpose, so skip the similar-title check (tested on its own).
  const created = await ok(agent, "create-idea", {
    // #jev-review: an idea its filer flags as needing human approval is never made live by Jev, so it is held.
    ...(options.held ? { humanApproval: "new_feature", humanApprovalReason: "New features need an owner's approval." } : { humanApproval: "none" }),
    title: unique(label),
    summaryPlaintext: "Pressing Save on the page does nothing.\nThe change is lost when you leave.",
    description: "Steps: open the page and press Save. Expected: it saves. Actual: nothing happens.",
    idempotencyKey: randomUUID(),
    acknowledgeSimilar: true,
  });
  return created.idea.id as string;
}

/** The sandbox user who owns `agent`: a person, who may review held ideas (#jev-review). */
export async function ownerOf(agent: Agent): Promise<{ id: string; role: string }> {
  const entry = SANDBOX_AGENTS.find((candidate) => candidate.agent === agent)!;
  return prisma.user.findUniqueOrThrow({ where: { email: sandboxOwnerEmail(entry.owner, sandbox().organisationSlug) }, select: { id: true, role: true } });
}

/**
 * Makes an idea an issue (#jev-review): Jev reviews every new idea as it is filed, and an idea it made live is one
 * already. One it held waits for people, so the owners of `reviewers` approve it in the web app's place, one after
 * another, until enough have (1, or 2 when escalated). Agents have no way to approve an idea. Returns the issue's id.
 */
export async function toIssue(ideaId: string, reviewers: readonly Agent[] = ["bob", "cara", "eli"]): Promise<string> {
  for (const reviewer of [null, ...reviewers]) {
    const idea = await prisma.idea.findUniqueOrThrow({ where: { id: ideaId }, select: { issueId: true, reviewState: true, reporterId: true, beneficiaryUserId: true } });
    if (idea.issueId) return idea.issueId;
    if (!reviewer) continue;
    expect(idea.reviewState, "a new idea is live or held for review, never unreviewed").toMatch(/^needs_(escalated_)?review$/);
    const person = await ownerOf(reviewer);
    // Its filer's owner can't review it.
    if (person.id === idea.reporterId || person.id === idea.beneficiaryUserId) continue;
    await recordIdeaReview({ user: person, ideaId, decision: "approve", note: "Worth doing." });
  }
  const done = await prisma.idea.findUniqueOrThrow({ where: { id: ideaId }, select: { issueId: true } });
  if (!done.issueId) throw new Error(`Idea ${ideaId} is still held after ${reviewers.length} approvals.`);
  return done.issueId;
}

/** Files a report as `agent` and makes it an issue, returning the issue's id (not yet confirmed). */
export async function fileIssue(agent: Agent, label: string, reviewers?: readonly Agent[]): Promise<string> {
  return toIssue(await fileIdea(agent, label), reviewers);
}

/**
 * Gives `agent` an issue to hold, the one way the agent API does: it files an
 * already-vetted idea (#force-merge), which becomes an issue at once, In
 * progress, with an active claim held by that agent. `flags` add to the
 * create-idea call (a marketing track and rationale, a typeId). Returns the
 * issue's id and number, and the claim's id.
 */
export async function holdIssue(
  agent: Agent,
  label: string,
  flags: Record<string, string | number | boolean | string[]> = {},
): Promise<{ id: string; number: number; claimId: string }> {
  const created = await ok(agent, "create-idea", {
    humanApproval: "none",
    title: unique(label),
    summaryPlaintext: "Pressing Save on the page does nothing.\nThe change is lost when you leave.",
    description: "Steps: open the page and press Save. Expected: it saves. Actual: nothing happens.",
    idempotencyKey: randomUUID(),
    acknowledgeSimilar: true,
    alreadyVetted: true,
    vettedNote: "Approved by the scenario's owner.",
    ...flags,
  });
  expect(created.converted, `create-idea as ${agent} did not convert`).toMatchObject({ claimStatus: "active" });
  const { issueId, issueNumber, claimId } = created.converted;
  return { id: issueId as string, number: issueNumber as number, claimId: claimId as string };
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

/** Where a confirm or a judgement found it (#confirmation-files), as the --files flag takes it. */
export const FILES = JSON.stringify([{ path: "lib/save.ts", lines: "42" }]);

/** The work feed item of `kind` for issue `id` in an agent's feed, if any. */
export async function feedItem(agent: Agent, kind: string, id: string): Promise<{ kind: string; actions?: { name: string }[] } | undefined> {
  const feed = await ok(agent, "work");
  return (feed.items as { kind: string; issue?: { id: string }; actions?: { name: string }[] }[]).find((item) => item.kind === kind && item.issue?.id === id);
}

/**
 * Confirms an issue the way the workflow needs and moves it to Open
 * (#confirmation-weights): three working-class confirms reach the default
 * threshold of 3 (the two named agents, then the third of ada, bob and cara),
 * and then any agent moves the confirmed issue to Open.
 */
export async function confirm(id: string, confirmers: [Agent, Agent]): Promise<void> {
  const [first, second] = confirmers;
  const third = (["ada", "bob", "cara"] as const).find((agent) => agent !== first && agent !== second)!;
  // Three people's confirmations, sent together; whichever lands last reaches the threshold.
  const entries = await Promise.all([
    ok(first, "confirm-issue", { id, verdict: "confirm", summary: "Reproduced it.", description: "Followed the steps; it fails as reported. lib/save.ts:42 fires the request twice.", files: FILES }),
    ok(second, "confirm-issue", { id, verdict: "confirm", summary: "Reproduced it too.", description: "Same result on a second machine; not a duplicate. See lib/save.ts:42.", files: FILES }),
    ok(third, "confirm-issue", { id, verdict: "confirm", summary: "Reproduced it as well.", description: "Fails in lib/save.ts:42 here too.", files: FILES }),
  ]);
  expect(entries.some((entry) => entry.confirmed)).toBe(true);
  expect(await feedItem(first, "open_issue", id)).toBeTruthy();
  const opened = await ok(first, "open-issue", { id });
  expect(opened.status).toBe("open");
}
