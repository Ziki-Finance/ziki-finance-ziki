import type { Prisma } from "@prisma/client";
import { databaseErrorReason } from "@/lib/db-error";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_PROJECT_WORKFLOW,
  resolveWorkflowGates,
  workflowValues,
  type ProjectWorkflowValues,
  type StoredWorkflow,
  type StoredWorkflowGates,
  type WorkflowGateValues,
} from "@/lib/workflow-config";

type Db = typeof prisma | Prisma.TransactionClient;

/** Short enough that another instance notices a change, long enough to help. */
const CACHE_TTL_MS = 30_000;
const CACHE_MAX = 1000;

const cache = new Map<string, { value: ProjectWorkflowValues; expiresAt: number }>();

/**
 * The workflow dials for one project (#595). Reads the project's row, not a
 * module constant. A missing row falls back to the defaults so a project that
 * predates the migration, or a test double without the delegate, still works.
 *
 * The idea vote threshold and the issue confirmations (#workflow-gates) are the project's own, else its
 * organisation's, else none (0 is off). The human approvals count follows the same order, ending at 1.
 *
 * The cache is keyed by project id, so one project's settings can never be
 * returned for another. Updates call `invalidateWorkflow()`; other instances
 * pick the change up within the TTL.
 */
export async function workflowFor(
  projectId: string,
  db: Db = prisma,
): Promise<ProjectWorkflowValues> {
  const cached = cache.get(projectId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const delegate = (db as { projectWorkflow?: { findUnique?: (args: unknown) => Promise<unknown> } })
    .projectWorkflow;
  if (typeof delegate?.findUnique !== "function") {
    return { ...DEFAULT_PROJECT_WORKFLOW };
  }

  let row: WorkflowRow | null;
  try {
    row = (await delegate.findUnique({
      where: { projectId },
      select: {
        confirmationsNeeded: true,
        verdictsNeeded: true,
        autoMerge: true,
        ideaThreshold: true,
        abandonCheckMinutes: true,
        abandonThreshold: true,
        closeThreshold: true,
        governance: true,
        managerVoteWeight: true,
        acceptThreshold: true,
        revisionLimit: true,
        humanApprovalsNeeded: true,
        // #human-approval-gate: a project without its own count uses its organisation's.
        project: {
          select: { organisation: { select: { humanApprovalsNeeded: true, defaultIdeaThreshold: true, defaultConfirmationsNeeded: true } } },
        },
      },
    })) as WorkflowRow | null;
  } catch (error) {
    // The team page reads this for every member. A database that has not
    // created ProjectWorkflow yet must use the defaults, not take the page down.
    if (!databaseErrorReason(error)) throw error;
    console.error("[workflow] project workflow is unavailable", error);
    return { ...DEFAULT_PROJECT_WORKFLOW };
  }

  // Never cache a missing row: creating the row later should take effect at
  // once, not after the TTL. Its approvals count is still the organisation's.
  if (!row) {
    return { ...DEFAULT_PROJECT_WORKFLOW, humanApprovalsNeeded: (await organisationApprovalsNeeded(projectId, db)) ?? DEFAULT_PROJECT_WORKFLOW.humanApprovalsNeeded };
  }

  // #human-approval-gate: the project's count, else its organisation's, else 1.
  const { project, ...dials } = row;
  const organisation = project?.organisation;
  const gates = resolveWorkflowGates(dials, organisation && { ideaThreshold: organisation.defaultIdeaThreshold, confirmationsNeeded: organisation.defaultConfirmationsNeeded });
  const value = workflowValues({ ...dials, ...gates }, organisation?.humanApprovalsNeeded);
  // A transaction client sees data that may roll back; only the shared client
  // populates the process-wide cache.
  if (db === prisma) {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(projectId, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  }
  return value;
}

type WorkflowRow = StoredWorkflow & {
  project?: {
    organisation?: { humanApprovalsNeeded?: number | null; defaultIdeaThreshold?: number | null; defaultConfirmationsNeeded?: number | null } | null;
  } | null;
};

/**
 * An organisation's own gates (#workflow-gates; null where it uses the built-in default) and what its projects
 * inherit from them, for the settings pages.
 */
export async function organisationWorkflowGates(
  organisationId: string,
  db: Db = prisma,
): Promise<{ stored: Required<StoredWorkflowGates>; inherited: WorkflowGateValues }> {
  const organisation = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { defaultIdeaThreshold: true, defaultConfirmationsNeeded: true },
  });
  const stored = {
    ideaThreshold: organisation?.defaultIdeaThreshold ?? null,
    confirmationsNeeded: organisation?.defaultConfirmationsNeeded ?? null,
  };
  return { stored, inherited: resolveWorkflowGates(null, stored) };
}

/** The organisation's approvals count for a project with no workflow row; null when it can't be read. */
async function organisationApprovalsNeeded(projectId: string, db: Db): Promise<number | null> {
  const delegate = (db as { project?: { findUnique?: unknown } }).project;
  if (typeof delegate?.findUnique !== "function") return null;
  try {
    const project = await db.project.findUnique({ where: { id: projectId }, select: { organisation: { select: { humanApprovalsNeeded: true } } } });
    return project?.organisation.humanApprovalsNeeded ?? null;
  } catch (error) {
    if (!databaseErrorReason(error)) throw error;
    return null;
  }
}

/** Drop one project's cached settings after a committed edit. */
export function invalidateWorkflow(projectId: string): void {
  cache.delete(projectId);
}

/** Drop every cached project's settings, after an organisation-wide edit (its human approvals count or its gates). */
export function invalidateAllWorkflows(): void {
  cache.clear();
}

/** Tests only. */
export function resetWorkflowCache(): void {
  cache.clear();
}
