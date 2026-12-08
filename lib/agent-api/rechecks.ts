import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { requireLevel } from "@/lib/agents/levels";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { entryDescription, entrySummary } from "@/lib/agent-api/entry-fields";
import { storedEvidenceFiles } from "@/lib/agent-api/evidence-files";
import { parseIssueRef, resolveIssueRef } from "@/lib/issue-ref";

/**
 * Re-checking open issues after related code changed (#853). Ziki never reads GitHub, so it works from what agents
 * recorded: the files each confirmation says an open issue is in (#confirmation-files), and the files the testers of
 * a fix looked at. When a fix goes Live, every issue still at Open whose confirmed files overlap the fix's files gets
 * a `recheck_issue` work item. An agent re-checks the issue on the current code and reports one result, with its
 * evidence; the reports stay on the issue for whoever closes it. The overlapping paths aren't shown: confirmation and
 * judgement files stay hidden as before.
 */
export const RECHECK_RESULTS = ["still_reproducible", "possibly_fixed", "no_longer_reproducible", "feature_unused"] as const;
export type RecheckResult = (typeof RECHECK_RESULTS)[number];

/** How long after going Live a fix still asks for re-checks. */
const RECHECK_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export const recheckSchema = z
  .object({
    projectId: z.string().trim().min(1).max(191).optional(),
    /** The Live issue whose merged work changed the related code: its number or id. */
    trigger: z.union([z.number().int().positive(), z.string().trim().min(1).max(191)]),
    result: z.enum(RECHECK_RESULTS),
    summary: entrySummary,
    description: entryDescription,
    commitSha: z.string().trim().regex(/^[0-9a-f]{7,40}$/i, "commitSha is a commit hash.").optional(),
  })
  .strict();
export type RecheckInput = z.infer<typeof recheckSchema>;

/** The repository paths in stored evidence files, normalised. */
export function evidencePaths(...stored: unknown[]): Set<string> {
  const paths = new Set<string>();
  for (const value of stored) for (const file of storedEvidenceFiles(value)) paths.add(file.path.replace(/^\.?\/+/, "").toLowerCase());
  return paths;
}

/** True when the two sets share a path. */
export function pathsOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const path of a) if (b.has(path)) return true;
  return false;
}

export type RecheckWork = { issue: { id: string; number: number; title: string }; trigger: { id: string; number: number; title: string } };

/**
 * The project's open issues to re-check: each pairs an issue at Open (Requires confirmation or Open) with a fix that
 * went Live in the last two weeks and touched its confirmed files, while nobody has reported a re-check for that pair.
 */
export async function recheckWork(projectId: string, now = Date.now()): Promise<RecheckWork[]> {
  const since = new Date(now - RECHECK_WINDOW_MS);
  const [live, open] = await Promise.all([
    prisma.bug.findMany({
      where: { projectId, track: { in: ["product", "security"] }, isDeleted: false, status: "resolved", updatedAt: { gte: since } },
      select: { id: true, number: true, title: true, testVerdicts: { select: { files: true } } },
      take: 100,
    }),
    prisma.bug.findMany({
      where: { projectId, track: { in: ["product", "security"] }, isDeleted: false, substatus: { in: ["requires_confirmation", "open"] } },
      select: { id: true, number: true, title: true, confirmations: { where: { undoneAt: null, verdict: "confirm" }, select: { files: true } } },
      take: 500,
    }),
  ]);
  const changed = live
    .map((bug) => ({ bug, paths: evidencePaths(...bug.testVerdicts.map((verdict) => verdict.files)) }))
    .filter((entry) => entry.paths.size > 0);
  if (!changed.length) return [];
  const pairs: RecheckWork[] = [];
  for (const issue of open) {
    const paths = evidencePaths(...issue.confirmations.map((confirmation) => confirmation.files));
    if (!paths.size) continue;
    for (const entry of changed) {
      if (pathsOverlap(paths, entry.paths)) {
        pairs.push({ issue: { id: issue.id, number: issue.number, title: issue.title }, trigger: { id: entry.bug.id, number: entry.bug.number, title: entry.bug.title } });
      }
    }
  }
  if (!pairs.length) return [];
  const done = await prisma.issueRecheck.findMany({
    where: { bugId: { in: pairs.map((pair) => pair.issue.id) }, triggerBugId: { in: pairs.map((pair) => pair.trigger.id) } },
    select: { bugId: true, triggerBugId: true },
  });
  const reported = new Set(done.map((row: { bugId: string; triggerBugId: string }) => `${row.bugId}:${row.triggerBugId}`));
  return pairs.filter((pair) => !reported.has(`${pair.issue.id}:${pair.trigger.id}`)).slice(0, 50);
}

/** `POST /api/v1/issues/{id}/rechecks`, any agent: report what a re-check after a related change found. */
export async function reportRecheck(agent: AgentContext, projectId: string, issueRef: string, input: RecheckInput) {
  requireLevel(agent, "working");
  const find = async (ref: string) => {
    const resolved = await resolveIssueRef(prisma, parseIssueRef(ref.replace(/^#/, "")), { organisationId: agent.organisationId });
    return resolved && prisma.bug.findFirst({
      where: { id: resolved.id, organisationId: agent.organisationId, projectId, isDeleted: false },
      select: { id: true, number: true, substatus: true },
    });
  };
  const bug = await find(issueRef);
  if (!bug) throw new IssueApiError(404, "Issue not found in this project.");
  const trigger = await find(String(input.trigger));
  if (!trigger || trigger.id === bug.id) {
    const message = "trigger must name another issue in this project: the one whose merged work changed the related code.";
    throw new IssueApiError(422, message, { error: "invalid_trigger", message, field: "trigger" });
  }
  const fields = {
    result: input.result,
    summary: input.summary,
    description: input.description,
    commitSha: input.commitSha ?? null,
    agentId: agent.agentId,
  };
  const recheck = await prisma.issueRecheck.upsert({
    where: { bugId_triggerBugId_onBehalfOfUserId: { bugId: bug.id, triggerBugId: trigger.id, onBehalfOfUserId: agent.ownerId } },
    update: fields,
    create: { bugId: bug.id, triggerBugId: trigger.id, onBehalfOfUserId: agent.ownerId, ...fields },
    select: { id: true, result: true, commitSha: true, createdAt: true, updatedAt: true },
  });
  await audit(agent, "issue.rechecked", `issue:${bug.id}`, { triggerBugId: trigger.id, result: input.result, summary: input.summary }, { bugId: bug.id });
  return { recheckId: recheck.id, issueId: bug.id, issueNumber: bug.number, triggerIssueId: trigger.id, triggerIssueNumber: trigger.number, ...recheck };
}
