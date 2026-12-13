import "server-only";
import type { Prisma, PrismaClient, ReproductionResult } from "@prisma/client";
import { z } from "zod";
import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { prisma } from "@/lib/prisma";
import { canSeeType, type CategoryViewer } from "@/lib/category-access";
import { defaultTypesMissing, ensureDefaultIssueTypes } from "@/lib/issue-types";
import { PRIORITY_LABELS } from "@/lib/priority";
import {
  DOMAIN_LABELS, DOMAINS, REPRODUCTION_LABELS, SEVERITIES, SEVERITY_LABELS, TRIAGE_PRIORITIES, TRIAGE_PRIORITY_LEVEL, triagePending, triagePriorityOf,
} from "@/lib/triage-labels";

/**
 * Triage: an Open ticket waits for triage until a person or an agent sets its type, priority and severity, and the
 * domain when one fits. Until then it can still be claimed; agents are asked to triage it first (the `triage_issue`
 * work item). It can be triaged again while it is Open. The priority triage sets is the ticket's priority: votes
 * (lib/priority.ts) count only before it.
 *
 * Reproductions are separate and can be recorded at any time: each is a comment saying what was tried, with a result.
 * The latest is whether the ticket is reproduced now; all of them are kept.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const triageFields = {
  /** The type's id, or its name in any case. */
  type: z.string().trim().min(1).max(191),
  priority: z.enum(TRIAGE_PRIORITIES),
  severity: z.enum(SEVERITIES),
  domain: z.enum(DOMAINS).nullable().optional(),
};
export const triageSchema = z.object(triageFields).strict();
export type TriageInput = z.infer<typeof triageSchema>;

export type TriageActor = { userId: string; agentId: string | null };

export type TriageFailure = { ok: false; status: number; error: string; message: string; types?: string[] };

const fail = (status: number, error: string, message: string): TriageFailure => ({ ok: false, status, error, message });

/** The types a ticket can be triaged as: the organisation's active ones this viewer may see, marketing's left out. */
export async function triageTypes(db: Db, organisationId: string, viewer: CategoryViewer): Promise<{ id: string; name: string; description: string | null }[]> {
  const read = () => db.issueType.findMany({
    where: { organisationId, ...PRODUCT_TRACK, isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, description: true },
  });
  let types = await read();
  // An organisation gets its default types the first time they are needed.
  if (defaultTypesMissing(types.map((type) => type.name))) {
    await ensureDefaultIssueTypes(organisationId);
    types = await read();
  }
  return types.filter((type) => canSeeType(viewer, type.id));
}

/** Sets the ticket's triage, in the caller's transaction. The caller has checked who may. */
export async function triageTicket(
  tx: Prisma.TransactionClient,
  ticket: { id: string; organisationId: string },
  actor: TriageActor,
  viewer: CategoryViewer,
  input: TriageInput,
): Promise<{ ok: true; typeId: string; typeName: string } | TriageFailure> {
  await tx.$queryRaw`SELECT id FROM "Bug" WHERE id = ${ticket.id} FOR UPDATE`;
  const bug = await tx.bug.findFirst({ where: { id: ticket.id, isDeleted: false }, select: { status: true, track: true, triagedAt: true } });
  if (!bug) return fail(404, "not_found", "Issue not found.");
  if (bug.track === "marketing") return fail(422, "wrong_track", "Marketing tickets aren't triaged.");
  if (bug.status !== "open") return fail(409, "not_open", "Only Open tickets are triaged.");

  const types = await triageTypes(tx, ticket.organisationId, viewer);
  const type = types.find((item) => item.id === input.type) ?? types.find((item) => item.name.toLowerCase() === input.type.toLowerCase());
  if (!type) return { ...fail(422, "invalid_type", `Pick one of these types: ${types.map((item) => item.name).join(", ")}.`), types: types.map((item) => item.name) };

  const domain = input.domain ?? null;
  const level = TRIAGE_PRIORITY_LEVEL[input.priority];
  await tx.bug.update({
    where: { id: ticket.id },
    data: {
      typeId: type.id, severity: input.severity, domain,
      // Votes no longer make the priority, so none are counted.
      priority: level, priorityVoteCount: 0,
      triagedAt: new Date(), triagedById: actor.userId, triagedByAgentId: actor.agentId,
    },
  });
  const words = [type.name, `${PRIORITY_LABELS[level]} priority`, `${SEVERITY_LABELS[input.severity]} severity`, ...(domain ? [`${DOMAIN_LABELS[domain]} domain`] : [])];
  await tx.bugActivity.create({
    data: {
      bugId: ticket.id, actorId: actor.userId, type: "triaged",
      summary: `triaged this${bug.triagedAt ? " again" : ""}: ${words.join(", ")}`,
      metadata: { typeId: type.id, priority: input.priority, severity: input.severity, domain, ...(actor.agentId ? { agentId: actor.agentId } : {}) },
    },
  });
  return { ok: true, typeId: type.id, typeName: type.name };
}

/** Records one try at reproducing the ticket, told in the comment, in the comment's own transaction. */
export async function recordReproduction(
  tx: Prisma.TransactionClient,
  input: { bugId: string; commentId: string; result: ReproductionResult; actor: TriageActor },
): Promise<{ id: string }> {
  const { bugId, commentId, result, actor } = input;
  const row = await tx.ticketReproduction.create({ data: { bugId, commentId, result, userId: actor.userId, agentId: actor.agentId }, select: { id: true } });
  await tx.bugActivity.create({
    data: {
      bugId, actorId: actor.userId, type: "reproduction_recorded",
      summary: `recorded this as ${REPRODUCTION_LABELS[result].toLowerCase()}`,
      metadata: { result, commentId, ...(actor.agentId ? { agentId: actor.agentId } : {}) },
    },
  });
  return row;
}

const personSelect = { select: { id: true, name: true } } as const;

export type Triage = Awaited<ReturnType<typeof readTriage>>;

/** The ticket's triage and its reproductions, newest first: what the Triage card and the agent API both show. */
export async function readTriage(bugId: string, db: Db = prisma) {
  const bug = await db.bug.findUniqueOrThrow({
    where: { id: bugId },
    select: {
      status: true, track: true, priority: true, severity: true, domain: true, triagedAt: true,
      type: personSelect, triagedBy: personSelect, triagedByAgent: personSelect,
      reproductions: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
        select: {
          id: true, result: true, createdAt: true, user: personSelect, agent: personSelect,
          comment: { select: { id: true, summary: true, body: true, deletedAt: true } },
        },
      },
    },
  });
  const reproductions = bug.reproductions.map(({ comment, ...entry }) => ({
    ...entry,
    // A deleted comment takes its words with it; the result stays.
    comment: comment && !comment.deletedAt ? { id: comment.id, summary: comment.summary, body: comment.body } : null,
  }));
  return {
    pending: triagePending(bug),
    type: bug.type,
    priority: bug.triagedAt ? triagePriorityOf(bug.priority) : null,
    severity: bug.severity,
    domain: bug.domain,
    triagedAt: bug.triagedAt,
    triagedBy: bug.triagedBy,
    triagedByAgent: bug.triagedByAgent,
    /** The latest result, or null when nobody has tried. */
    reproduction: reproductions[0]?.result ?? null,
    reproductions,
  };
}
