import { typeFitsTrack, wrongTrackMessage } from "@/lib/marketing/idea-track";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient, type Status, type WorkTrack } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  fallbackTerms,
  normalizeQuery,
  pickSimilar,
  shouldSearch,
  SIMILAR_LIMIT,
  SIMILAR_STATUSES,
  type ScoredIssue,
  type SimilarIssue,
} from "@/lib/similar-issues";

/**
 * What happens when an agent files a ticket (#441, #one-ticket): the create route calls `createTicketWithPolicy` and maps its
 * result to a response; it does not repeat any of these rules:
 *
 * - `Idempotency-Key` is required. The same agent and key within 24 hours
 *   returns the ticket it already made instead of inserting another.
 * - Open issues with a similar title in the same project are a `409` with the
 *   matches, until the agent repeats the same key with `acknowledgeSimilar`.
 * - `typeId`, when given, must be an active issue type.
 *
 * It also exports the `(createdAt, id)` cursor #429 pages lists with.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/** How long a key keeps returning the ticket it made. */
export const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_KEY_MAX = 255;

/** Stable JSON serialization so equivalent request objects hash consistently. */
function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
}

/** Hash the normalized issue-create payload for idempotency comparisons. */
export function hashCreateRequest(body: unknown): string {
  return createHash("sha256").update(stableJson(body)).digest("hex");
}

/** A key is 1–255 visible ASCII characters, like a UUID or a hash. */
export function parseIdempotencyKey(raw: string | null | undefined): string | null {
  const key = raw?.trim();
  if (!key || key.length > IDEMPOTENCY_KEY_MAX) return null;
  return /^[\x21-\x7e]+$/.test(key) ? key : null;
}

/** `acknowledgeSimilar` from a JSON body or a query string. */
export function isAcknowledged(value: unknown): boolean {
  return value === true || value === "true" || value === "1";
}

// ---------------------------------------------------------------------------
// Similar issues
// ---------------------------------------------------------------------------

/** The filer's own tickets this recent don't count as similar (#1511): it is filing a batch. */
export const OWN_RECENT_MS = 60 * 60 * 1000;

/** Searched over, then cut to SIMILAR_LIMIT once scored (as /api/issues/similar). */
const CANDIDATES = 10;

/**
 * Open issues in this project whose title looks like `title`, using the same
 * scoring as the reporter's "is it one of these?" hint (lib/similar-issues.ts).
 */
export async function findSimilarIssues(
  db: Db,
  scope: { organisationId: string; projectId: string },
  title: string,
  /** Only work on this track counts: a marketing task never duplicates a product report. */
  track: WorkTrack = "product",
  /** Count tickets still in Feedback (not approved yet) too: a second report of the same thing is a duplicate as well. */
  includeFeedback = true,
  /** Leave out tickets this agent filed since this time (#1511). */
  ownRecent?: { agentId: string; since: Date },
): Promise<SimilarIssue[]> {
  const query = normalizeQuery(title);
  if (!shouldSearch(query)) return [];
  // No agent to leave out: no ticket has an empty agent id, so nothing is left out.
  const ownAgent = ownRecent?.agentId ?? "";
  const ownSince = ownRecent?.since ?? new Date(0);
  const statuses: string[] = includeFeedback ? [...SIMILAR_STATUSES, "feedback"] : [...SIMILAR_STATUSES];
  try {
    const rows = await db.$queryRaw<ScoredIssue[]>`
      SELECT "id", "number", "title", "status"::text AS "status", "priority", 'issue' AS "kind",
             GREATEST(similarity("title", ${query}), word_similarity(${query}, "title")) AS "score"
      FROM "Bug"
      WHERE "isDeleted" = false
        AND "track"::text = ${track}
        AND "organisationId" = ${scope.organisationId}
        AND "projectId" = ${scope.projectId}
        AND "status"::text = ANY(${statuses})
        AND ("title" % ${query} OR ${query} <% "title")
        AND NOT ("createdByAgentId" IS NOT NULL AND "createdByAgentId" = ${ownAgent} AND "createdAt" > ${ownSince})
      ORDER BY "score" DESC
      LIMIT ${CANDIDATES}`;
    return pickSimilar(rows);
  } catch (error) {
    console.error("[agent-create] trigram search failed; using plain matching for this request", error);
  }
  const terms = fallbackTerms(query);
  if (terms.length < 1) return [];
  const titleMatch = terms.map((t) => ({ title: { contains: t, mode: "insensitive" as const } }));
  const notOwnRecent = ownRecent ? { NOT: { createdByAgentId: ownRecent.agentId, createdAt: { gt: ownRecent.since } } } : {};
  const issues = await db.bug.findMany({
    where: { organisationId: scope.organisationId, projectId: scope.projectId, track, isDeleted: false, status: { in: statuses as Status[] }, AND: titleMatch, ...notOwnRecent },
    select: { id: true, number: true, title: true, status: true, priority: true },
    orderBy: [{ priority: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    take: SIMILAR_LIMIT,
  });
  return issues.map((issue) => ({ ...issue, kind: "issue" as const }));
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

/** The fields the policy decides; the route adds title, description and the rest. */
export type PolicyFields = { typeId: string | null };

export type CreatePolicyInput = {
  /** Limits for the transaction that writes the ticket, when it also stores files. */
  transaction?: { timeout: number; maxWait: number };
  agent: { agentId: string; organisationId: string };
  projectId: string;
  /** The raw `Idempotency-Key` header. */
  idempotencyKey: string | null | undefined;
  /** SHA-256 hash of the normalized create request. */
  requestHash: string;
  /** Already validated by the route; used for the similar-issue check. */
  title: string;
  typeId?: unknown;
  /** Product (the default) or marketing: decides which types fit and which reports count as similar. */
  track?: WorkTrack;
  acknowledgeSimilar?: unknown;
  /**
   * Work done once every check has passed and before the insert, outside any transaction: the LLM call that writes
   * the ticket up (#llm-budget, `POST /api/v1/issues/llm-structured`). The key is held while it runs, so a concurrent
   * retry with the same key is `409` instead of doing (and paying for) it twice; a replay never reaches it. When it
   * throws, the key is let go so the request can be retried.
   */
  prepare?: () => Promise<void>;
  /** Inserts the ticket inside the policy's transaction and returns its id. */
  insert: (tx: Prisma.TransactionClient, fields: PolicyFields) => Promise<{ id: string }>;
  now?: Date;
};

export type CreatePolicyResult =
  | { status: 201; ticketId: string; replayed: false }
  | { status: 200; ticketId: string; replayed: true }
  | { status: 400; error: "missing_idempotency_key" | "invalid_idempotency_key"; message: string }
  | { status: 422; error: "invalid_type"; message: string }
  | { status: 422; error: "wrong_track"; message: string }
  | { status: 409; error: "similar_issues"; message: string; matches: SimilarIssue[] }
  | { status: 409; error: "idempotency_conflict"; message: string };

/** An active issue type on the ticket's track, `null` for none, or why the given one can't be used. */
type TypeCheck = { ok: true; typeId: string | null } | { ok: false; error: "invalid_type" | "wrong_track" };

async function resolveTypeId(
  db: Db,
  typeId: unknown,
  organisationId: string,
  track: WorkTrack,
): Promise<TypeCheck> {
  if (typeId === undefined || typeId === null || typeId === "") return { ok: true, typeId: null };
  if (typeof typeId !== "string" || typeId.length > 191) return { ok: false, error: "invalid_type" };
  const type = await db.issueType.findUnique({
    where: { id_organisationId: { id: typeId, organisationId } },
    select: { isActive: true, track: true },
  });
  if (!type?.isActive) return { ok: false, error: "invalid_type" };
  if (!typeFitsTrack(type.track, track)) return { ok: false, error: "wrong_track" };
  return { ok: true, typeId };
}

/**
 * #1653: how long a key may be held by a request that made nothing before it counts as failed. A request that dies
 * mid-way (a crash, a timeout) leaves its key held with no ticket; after this, a retry with the same key runs again
 * instead of being refused for good. Longer than the slowest request (the write-up's LLM call).
 */
export const HELD_KEY_STALE_MS = 5 * 60_000;

/**
 * The ticket an unexpired key already made, or `null`. Failed calls are never cached (#1653): a key a request
 * held and let go of is gone, and one held past HELD_KEY_STALE_MS with nothing made is let go here.
 */
async function replayFor(db: Db, agentId: string, key: string, cutoff: Date, now: Date = new Date()) {
  const existing = await db.idempotencyKey.findUnique({
    where: { agentId_key: { agentId, key } },
    select: { id: true, bugId: true, createdAt: true, requestHash: true, response: true },
  });
  if (!existing || existing.createdAt <= cutoff) return null;
  // A key with a saved answer (a marketing request, #marketing-request-split) is done, not held.
  if (!existing.bugId && existing.response === null && existing.createdAt.getTime() <= now.getTime() - HELD_KEY_STALE_MS) {
    await db.idempotencyKey.deleteMany({ where: { id: existing.id, bugId: null, response: { equals: Prisma.DbNull } } });
    return null;
  }
  return existing;
}

function replayOrConflict(
  existing: { bugId: string | null; requestHash: string | null },
  requestHash: string,
): CreatePolicyResult {
  if (existing.requestHash !== requestHash) {
    return {
      status: 409,
      error: "idempotency_conflict",
      message: "This Idempotency-Key was already used with a different request body.",
    };
  }
  if (existing.bugId) return { status: 200, ticketId: existing.bugId, replayed: true };
  return {
    status: 409,
    error: "idempotency_conflict",
    message: "A request with this Idempotency-Key is still in progress. Retry it shortly: a failed one never holds its key.",
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function createTicketWithPolicy(input: CreatePolicyInput): Promise<CreatePolicyResult> {
  const { agent, projectId } = input;
  const now = input.now ?? new Date();
  const cutoff = new Date(now.getTime() - IDEMPOTENCY_WINDOW_MS);

  if (!input.idempotencyKey?.trim()) {
    return {
      status: 400,
      error: "missing_idempotency_key",
      message: `Send an ${IDEMPOTENCY_HEADER} header so a retry can't create the ticket twice.`,
    };
  }
  const key = parseIdempotencyKey(input.idempotencyKey);
  if (!key) {
    return {
      status: 400,
      error: "invalid_idempotency_key",
      message: `${IDEMPOTENCY_HEADER} must be 1–${IDEMPOTENCY_KEY_MAX} visible ASCII characters, such as a UUID.`,
    };
  }

  // A retry only replays when its normalized request matches the original.
  const earlier = await replayFor(prisma, agent.agentId, key, cutoff, now);
  if (earlier) return replayOrConflict(earlier, input.requestHash);

  const track = input.track ?? "product";
  const type = await resolveTypeId(prisma, input.typeId, agent.organisationId, track);
  if (!type.ok) {
    return type.error === "wrong_track"
      ? { status: 422, error: "wrong_track", message: wrongTrackMessage(track) }
      : { status: 422, error: "invalid_type", message: "typeId is not an active issue type." };
  }
  const typeId = type.typeId;

  if (!isAcknowledged(input.acknowledgeSimilar)) {
    // #1511: the filer's own tickets from the last hour (a batch it is filing now) aren't matches.
    const matches = await findSimilarIssues(prisma, { organisationId: agent.organisationId, projectId }, input.title, track, true, {
      agentId: agent.agentId,
      since: new Date(now.getTime() - OWN_RECENT_MS),
    });
    if (matches.length > 0) {
      // A concurrent retry may have just created the ticket, whose title
      // match is still this request's: replay it instead.
      const justMade = await replayFor(prisma, agent.agentId, key, cutoff);
      if (justMade) return replayOrConflict(justMade, input.requestHash);
      return {
        status: 409,
        error: "similar_issues",
        message:
          'Open tickets with a similar title exist (in matches). If yours is different, send the same request again with the same Idempotency-Key and "acknowledgeSimilar": true in the JSON body (or ?acknowledgeSimilar=true).',
        matches,
      };
    }
  }

  const takeKey = async (tx: Prisma.TransactionClient) => {
    // A key older than the window is free to reuse.
    await tx.idempotencyKey.deleteMany({
      where: { agentId: agent.agentId, key, createdAt: { lte: cutoff } },
    });
    // Taking the key first means a concurrent retry waits on it, then fails
    // the unique check and replays this ticket below.
    const held = await tx.idempotencyKey.create({
      data: { agentId: agent.agentId, key, requestHash: input.requestHash, createdAt: now },
      select: { id: true },
    });
    return held.id;
  };
  // Lets go of a key held for `prepare` that made no ticket, so the request can be retried.
  const letGo = (id: string) =>
    prisma.idempotencyKey.deleteMany({ where: { id, bugId: null } }).catch((error: unknown) => {
      console.error("[create-policy] letting go of an idempotency key failed", error);
    });

  let heldId: string | null = null;
  try {
    if (input.prepare) {
      heldId = await prisma.$transaction(takeKey);
      try {
        await input.prepare();
      } catch (error) {
        await letGo(heldId);
        throw error;
      }
    }
    const held = heldId;
    let ticketId: string;
    try {
      ticketId = await prisma.$transaction(async (tx) => {
        const keyId = held ?? (await takeKey(tx));
        const idea = await input.insert(tx, { typeId });
        await tx.idempotencyKey.update({ where: { id: keyId }, data: { bugId: idea.id } });
        return idea.id;
      }, input.transaction);
    } catch (error) {
      if (held) await letGo(held);
      throw error;
    }
    return { status: 201, ticketId, replayed: false };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const winner = await replayFor(prisma, agent.agentId, key, cutoff);
    if (winner) return replayOrConflict(winner, input.requestHash);
    return {
      status: 409,
      error: "idempotency_conflict",
      message: "A request with this Idempotency-Key is in progress. Retry it shortly.",
    };
  }
}

// ---------------------------------------------------------------------------
// List cursor
// ---------------------------------------------------------------------------

/**
 * A position in a list ordered by `(createdAt, id)`. The id breaks ties, so
 * two issues created in the same millisecond are never skipped or repeated.
 * Offsets aren't used: a new issue would shift every later page.
 */
export type IssueCursor = { createdAt: Date; id: string };

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export function encodeCursor(cursor: IssueCursor): string {
  return Buffer.from(JSON.stringify([cursor.createdAt.toISOString(), cursor.id])).toString("base64url");
}

/** `null` for anything that isn't a cursor this module made. */
export function decodeCursor(raw: string | null | undefined): IssueCursor | null {
  if (!raw || raw.length > 200) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [iso, id] = value;
    if (typeof iso !== "string" || typeof id !== "string" || !id || id.length > 191) return null;
    const createdAt = new Date(iso);
    return Number.isNaN(createdAt.getTime()) ? null : { createdAt, id };
  } catch {
    return null;
  }
}

/** "desc" for newest first (lists), "asc" for oldest first (feeds). */
export type CursorDirection = "asc" | "desc";

/** Rows after `cursor` in `direction`. Empty when there's no cursor. */
export function cursorWhere(cursor: IssueCursor | null, direction: CursorDirection = "desc"): Prisma.BugWhereInput {
  if (!cursor) return {};
  const beyond = direction === "desc" ? "lt" : "gt";
  return {
    OR: [
      { createdAt: { [beyond]: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { [beyond]: cursor.id } },
    ],
  };
}

export function cursorOrderBy(direction: CursorDirection = "desc"): Prisma.BugOrderByWithRelationInput[] {
  return [{ createdAt: direction }, { id: direction }];
}

/** What a caller is told when `?limit=` is not a usable value (#454). */
export const LIMIT_RANGE_ERROR =
  `limit must be a whole number between 1 and ${MAX_PAGE_SIZE}; the default is ${DEFAULT_PAGE_SIZE}.`;

/**
 * A `?limit=` value. Absent means `DEFAULT_PAGE_SIZE`, a value above the
 * maximum is clamped to it, and anything that is not a whole number in range
 * is `null` so the caller can reject it with `LIMIT_RANGE_ERROR`.
 *
 * #454: this used to fall back to the default for every unusable value, so
 * `limit=0`, `limit=-5` and `limit=abc` all silently returned a 25-item page
 * and `limit=1.5` silently returned one item - a client sending the wrong
 * value never learned it had been ignored.
 */
export function pageSize(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return DEFAULT_PAGE_SIZE;
  const value = raw.trim();
  if (value === "") return DEFAULT_PAGE_SIZE;
  // Only digits: rejects "-5", "1.5", "abc", "1e3" and " 1 2 ".
  if (!/^\d+$/.test(value)) return null;
  const n = Number.parseInt(value, 10);
  if (n < 1) return null;
  return Math.min(n, MAX_PAGE_SIZE);
}

/**
 * Fetch `limit + 1` rows with `cursorWhere` and `cursorOrderBy`, then pass
 * them here: the extra row only says whether there's a next page.
 */
export function toPage<T extends IssueCursor>(rows: T[], limit: number): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > limit && last ? encodeCursor(last) : null };
}
