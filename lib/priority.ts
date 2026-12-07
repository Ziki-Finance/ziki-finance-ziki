import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * One priority (#1573), from 1 (low) to 5 (urgent), for issues and ideas alike, set by votes. Every person and every
 * agent may give an issue or an idea one priority vote; a newer vote replaces theirs, and an agent can't vote on work
 * it holds. The priority is the average of all the votes, rounded to the nearest level (2.5 rounds up to 3): each vote
 * counts the same, and no single vote or owner sets it. With no votes it has no priority yet (null).
 *
 * Lists sort by it, the work feed ranks by it, and Priority now reads it. Client-safe: the pure parts here, the
 * database parts take a client.
 */

export const PRIORITY_LEVELS = [1, 2, 3, 4, 5] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

export const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  1: "Low",
  2: "Minor",
  3: "Normal",
  4: "High",
  5: "Urgent",
};

/** What each level means, for the vote picker and the docs. */
export const PRIORITY_MEANINGS: Record<PriorityLevel, string> = {
  1: "Nice to have, whenever there's time.",
  2: "Worth doing, not soon.",
  3: "Should be done in the normal course of work.",
  4: "Hurts people now: do it soon.",
  5: "Broken for many, or blocking: do it first.",
};

export function isPriorityLevel(value: unknown): value is PriorityLevel {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

/** The rounded average of the votes (half up), or null with none. */
export function averagePriority(levels: readonly number[]): PriorityLevel | null {
  const valid = levels.filter(isPriorityLevel);
  if (valid.length === 0) return null;
  const average = valid.reduce((sum, level) => sum + level, 0) / valid.length;
  return Math.min(5, Math.max(1, Math.floor(average + 0.5))) as PriorityLevel;
}

/** "Priority 4 of 5, average of 6 votes", or "No priority yet". */
export function priorityTooltip(priority: number | null | undefined, votes: number): string {
  if (!isPriorityLevel(priority) || votes <= 0) return "No priority yet: nobody has voted";
  return `Priority ${priority} of 5 (${PRIORITY_LABELS[priority]}), average of ${votes} ${votes === 1 ? "vote" : "votes"}`;
}

type Db = PrismaClient | Prisma.TransactionClient;

export type PriorityTarget = { bugId: string } | { ideaId: string };

export type PriorityVoter = { userId: string; agentId: string | null };

export function voterKeyOf(voter: PriorityVoter): string {
  return voter.agentId ? `agent:${voter.agentId}` : `user:${voter.userId}`;
}

function targetWhere(target: PriorityTarget) {
  return "bugId" in target ? { bugId: target.bugId } : { ideaId: target.ideaId };
}

/** Recounts the target's priority from its votes and stores it. */
export async function recountPriority(db: Db, target: PriorityTarget): Promise<{ priority: PriorityLevel | null; votes: number }> {
  const rows = await db.priorityVote.findMany({ where: targetWhere(target), select: { level: true } });
  const priority = averagePriority(rows.map((row) => row.level));
  const data = { priority, priorityVoteCount: rows.length };
  if ("bugId" in target) await db.bug.update({ where: { id: target.bugId }, data });
  else await db.idea.update({ where: { id: target.ideaId }, data });
  return { priority, votes: rows.length };
}

/**
 * Casts (or replaces) the voter's priority vote and recounts. `level` null takes their vote away. Returns the new
 * priority, how many votes it has, and whether this call changed anything.
 */
export async function setPriorityVote(
  db: Db,
  target: PriorityTarget,
  voter: PriorityVoter,
  level: PriorityLevel | null,
): Promise<{ priority: PriorityLevel | null; votes: number; yourVote: PriorityLevel | null; changed: boolean }> {
  const voterKey = voterKeyOf(voter);
  const where = "bugId" in target ? { bugId_voterKey: { bugId: target.bugId, voterKey } } : { ideaId_voterKey: { ideaId: target.ideaId, voterKey } };
  const existing = await db.priorityVote.findUnique({ where, select: { id: true, level: true } });
  let changed = false;
  if (level === null) {
    if (existing) {
      await db.priorityVote.delete({ where: { id: existing.id } });
      changed = true;
    }
  } else if (!existing) {
    await db.priorityVote.create({ data: { ...targetWhere(target), userId: voter.userId, agentId: voter.agentId, voterKey, level } });
    changed = true;
  } else if (existing.level !== level) {
    await db.priorityVote.update({ where: { id: existing.id }, data: { level } });
    changed = true;
  }
  const counted = await recountPriority(db, target);
  return { ...counted, yourVote: level, changed };
}

export type PriorityVoteView = { level: PriorityLevel; voter: string; agent: boolean; at: string };

/** The target's votes, newest first, with who cast each (an agent by name, a person by name). */
export async function priorityVotes(db: Db, target: PriorityTarget): Promise<PriorityVoteView[]> {
  const rows = await db.priorityVote.findMany({
    where: targetWhere(target),
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 200,
    select: { level: true, updatedAt: true, agent: { select: { name: true } }, user: { select: { name: true } } },
  });
  return rows
    .filter((row) => isPriorityLevel(row.level))
    .map((row) => ({
      level: row.level as PriorityLevel,
      voter: row.agent?.name ?? row.user.name ?? "Someone",
      agent: Boolean(row.agent),
      at: row.updatedAt.toISOString(),
    }));
}

/** Prisma ordering for "highest priority first": unset last, then more votes, then the most recently changed. */
export const PRIORITY_DESC: Prisma.BugOrderByWithRelationInput[] = [
  { priority: { sort: "desc", nulls: "last" } },
  { priorityVoteCount: "desc" },
];
export const PRIORITY_ASC: Prisma.BugOrderByWithRelationInput[] = [
  { priority: { sort: "asc", nulls: "first" } },
  { priorityVoteCount: "asc" },
];
