import { Prisma, type MessageSender } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import type { Actor } from "@/lib/agents/registry";
import { activeIn } from "@/lib/agents/active-in";

/**
 * Messages (#messages): the one way people and agents write to each other.
 *
 * - A thread is one agent and the people it works for. Each agent has one default
 *   thread (`defaultFor` = its id, id `mt_<agentId>`); a further thread, a
 *   "session", is opened only when someone asks for one (the Clock card's "Start
 *   a new session", the Messages page's "New session").
 * - Who writes: a person (the agent's owner, or an owner or admin of an
 *   organisation it works in), the agent (in its own threads only), and Ziki (log
 *   entries: work started and ended, claim warnings, offers, replies, mentions,
 *   alerts), written in the same transaction as what they record.
 * - Unread for the person: only messages the agent wrote, after `ownerReadAt`, in
 *   threads of agents the person owns. Ziki entries are a log, not a ping, so an
 *   agent can only reach its person with its own words.
 * - Unread for the agent: what people and Ziki wrote after `agentReadAt`.
 *
 * Messages never touch a claim's clocks.
 */

type Db = typeof prisma | Prisma.TransactionClient;

/** The longest message: room for a queued step's whole prompt. */
export const MESSAGE_MAX = 8000;
export const THREAD_TITLE_MAX = 200;

const id = z.string().trim().min(1).max(191);

export type MessageResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const NOT_FOUND = "That agent doesn't exist, or it isn't yours to message.";

/** The id of an agent's default thread. Fixed, so it can be written with ON CONFLICT and found without a lookup. */
export function defaultThreadId(agentId: string): string {
  return `mt_${agentId}`;
}

/** A session's title, from the issue it was opened on: "#123 The header is unreadable". */
export function sessionTitle(bug: { number: number; title: string }): string {
  return `#${bug.number} ${bug.title}`.slice(0, THREAD_TITLE_MAX);
}

// ---------------------------------------------------------------------------
// Who may write
// ---------------------------------------------------------------------------

/**
 * The agent, and whether the actor may write to it: its owner, or an owner or
 * admin of an organisation it works in. `organisationId` is where a new thread
 * belongs: the owner's is the organisation the agent was first activated in; an
 * admin's is the organisation they run.
 */
export async function agentForPerson(actor: Actor, agentId: string) {
  const agent = await prisma.agent.findUnique({
    where: { id: agentId },
    select: {
      id: true, name: true, username: true, ownerUserId: true, revokedAt: true, instructions: true,
      activations: { where: { deactivatedAt: null }, orderBy: { activatedAt: "asc" }, select: { organisationId: true } },
    },
  });
  if (!agent) return null;
  const isOwner = agent.ownerUserId === actor.id;
  let organisationId: string | null = isOwner ? agent.activations[0]?.organisationId ?? null : null;
  if (!isOwner) {
    for (const row of agent.activations) {
      if (await isAdminOfOrganisation(actor, row.organisationId)) { organisationId = row.organisationId; break; }
    }
  }
  if (!organisationId) return null;
  return { agent: { ...agent, organisationId }, isOwner };
}

/** The agents a person may write to in an organisation: their own agents active there. For the Clock card and the workstream. */
export async function messageableAgents(userId: string, organisationId: string) {
  return prisma.agent.findMany({
    where: { ownerUserId: userId, revokedAt: null, ...activeIn(organisationId) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, name: true, username: true },
  });
}

// ---------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------

/**
 * The agent's default thread, made on first use. Safe inside a transaction and
 * against a concurrent writer: the insert skips when the thread already exists.
 */
export async function ensureDefaultThread(db: Db, agentId: string, organisationId: string): Promise<string> {
  const threadId = defaultThreadId(agentId);
  await db.$executeRaw`
    INSERT INTO "MessageThread" ("id", "organisationId", "agentId", "defaultFor", "lastMessageAt", "createdAt")
    VALUES (${threadId}, ${organisationId}, ${agentId}, ${agentId}, NOW(), NOW())
    ON CONFLICT DO NOTHING`;
  return threadId;
}

/** Open a session with an agent (#messages): a new thread with a title, perhaps about an issue. */
async function createSession(
  db: Db,
  input: { agentId: string; organisationId: string; createdById: string; title: string; bugId?: string | null },
): Promise<string> {
  const thread = await db.messageThread.create({
    data: {
      organisationId: input.organisationId,
      agentId: input.agentId,
      title: input.title.slice(0, THREAD_TITLE_MAX),
      bugId: input.bugId ?? null,
      createdById: input.createdById,
    },
    select: { id: true },
  });
  return thread.id;
}

// ---------------------------------------------------------------------------
// Ziki entries
// ---------------------------------------------------------------------------

export type ZikiEntry = {
  agentId: string;
  /** Where the default thread belongs if it has to be made now. */
  organisationId: string;
  /** What happened: "work.started", "work.ended", "claim.warned", "claim.reopened", "offer", "reply", "mention", "alert", "approval", "cluster". */
  event: string;
  body: string;
  bugId?: string | null;
  commentId?: string | null;
  /** The AgentEvent behind it, so a retry doesn't write it twice. */
  eventId?: string | null;
};

/**
 * Write Ziki entries in agents' default threads, in the caller's transaction.
 * They count as unread for the agent and never for a person.
 */
export async function writeZikiEntries(db: Db, entries: readonly ZikiEntry[]): Promise<number> {
  // Partial test doubles of the client have no message tables; nothing to write.
  if (!entries.length || typeof (db as { message?: unknown }).message === "undefined") return 0;
  const now = new Date();
  const threads = new Set<string>();
  const data: Prisma.MessageCreateManyInput[] = [];
  for (const entry of entries) {
    const threadId = await ensureDefaultThread(db, entry.agentId, entry.organisationId);
    threads.add(threadId);
    data.push({
      threadId,
      sender: "ziki",
      body: entry.body,
      event: entry.event,
      bugId: entry.bugId ?? null,
      commentId: entry.commentId ?? null,
      eventId: entry.eventId ?? null,
      createdAt: now,
    });
  }
  const { count } = await db.message.createMany({ data, skipDuplicates: true });
  if (count) await db.messageThread.updateMany({ where: { id: { in: [...threads] } }, data: { lastMessageAt: now } });
  return count;
}

export async function writeZikiEntry(db: Db, entry: ZikiEntry): Promise<number> {
  return writeZikiEntries(db, [entry]);
}

// ---------------------------------------------------------------------------
// A person writes
// ---------------------------------------------------------------------------

export const personMessageSchema = z.object({
  agentId: id,
  body: z.string().trim().min(1).max(MESSAGE_MAX),
  /** One of the agent's threads; the default thread when absent. */
  threadId: id.optional(),
  /** Open a new session for this message instead of writing in an existing thread. */
  newSession: z.boolean().optional(),
  /** The issue the message is about (a session opened from it is titled after it). */
  bugId: id.nullish(),
}).strict();
export type PersonMessageInput = z.infer<typeof personMessageSchema>;

/**
 * A person writes to an agent (#messages): in its default thread ("queue it
 * up"), in one of its sessions, or in a new session. The owner's own read
 * cursor moves past what they just wrote.
 */
export async function sendPersonMessage(
  actor: Actor,
  input: unknown,
): Promise<MessageResult<{ threadId: string; messageId: string }>> {
  const parsed = personMessageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Write a message of up to ${MESSAGE_MAX} characters.` };
  const { agentId, body, threadId: requestedThreadId, newSession, bugId } = parsed.data;
  const writable = await agentForPerson(actor, agentId);
  if (!writable) return { ok: false, error: NOT_FOUND };
  if (writable.agent.revokedAt) return { ok: false, error: "That agent is revoked." };
  const { agent, isOwner } = writable;

  const bug = bugId
    ? await prisma.bug.findFirst({ where: { id: bugId, isDeleted: false }, select: { id: true, number: true, title: true, organisationId: true } })
    : null;
  if (bugId && !bug) return { ok: false, error: "That issue doesn't exist." };

  if (requestedThreadId && !newSession) {
    const thread = await prisma.messageThread.findUnique({ where: { id: requestedThreadId }, select: { agentId: true } });
    if (!thread || thread.agentId !== agentId) return { ok: false, error: "That conversation isn't this agent's." };
  }

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const threadId = newSession
      ? await createSession(tx, {
          agentId,
          organisationId: bug?.organisationId ?? agent.organisationId,
          createdById: actor.id,
          title: bug ? sessionTitle(bug) : body.split("\n")[0].slice(0, 80),
          bugId: bug?.id ?? null,
        })
      : requestedThreadId ?? await ensureDefaultThread(tx, agentId, agent.organisationId);
    const message = await tx.message.create({
      data: { threadId, sender: "person", userId: actor.id, body, bugId: bug?.id ?? null, createdAt: now },
      select: { id: true },
    });
    await tx.messageThread.update({
      where: { id: threadId },
      data: { lastMessageAt: now, ...(isOwner ? { ownerReadAt: now } : {}) },
    });
    await audit({ agentId, organisationId: agent.organisationId }, "message.sent", message.id,
      { by: isOwner ? "owner" : "organisation_admin", threadId, newSession: Boolean(newSession) },
      { db: tx, actorUserId: actor.id });
    return { threadId, messageId: message.id };
  });
  return { ok: true, ...result };
}

/** The Messages page's "New session": an empty thread with a title. */
export async function openSession(
  actor: Actor,
  input: { agentId: string; title?: string | null; bugId?: string | null },
): Promise<MessageResult<{ threadId: string }>> {
  const writable = await agentForPerson(actor, input.agentId);
  if (!writable) return { ok: false, error: NOT_FOUND };
  if (writable.agent.revokedAt) return { ok: false, error: "That agent is revoked." };
  const bug = input.bugId
    ? await prisma.bug.findFirst({ where: { id: input.bugId, isDeleted: false }, select: { id: true, number: true, title: true, organisationId: true } })
    : null;
  const title = input.title?.trim() || (bug ? sessionTitle(bug) : `New session ${new Date().toISOString().slice(0, 10)}`);
  const threadId = await createSession(prisma, {
    agentId: input.agentId,
    organisationId: bug?.organisationId ?? writable.agent.organisationId,
    createdById: actor.id,
    title,
    bugId: bug?.id ?? null,
  });
  return { ok: true, threadId };
}

// ---------------------------------------------------------------------------
// A person reads
// ---------------------------------------------------------------------------

/** Unread for a person: messages their own agents wrote after the owner's read cursor. Ziki entries never count. */
export async function personUnreadCount(userId: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS "count"
    FROM "Message" m
    JOIN "MessageThread" t ON t."id" = m."threadId"
    JOIN "Agent" a ON a."id" = t."agentId"
    WHERE a."ownerUserId" = ${userId}
      AND m."sender" = 'agent'
      AND (t."ownerReadAt" IS NULL OR m."createdAt" > t."ownerReadAt")`;
  return rows[0]?.count ?? 0;
}

/** The same count per agent, for the agents dock. */
export async function personUnreadByAgent(userId: string): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ agentId: string; count: number }[]>`
    SELECT t."agentId" AS "agentId", COUNT(*)::int AS "count"
    FROM "Message" m
    JOIN "MessageThread" t ON t."id" = m."threadId"
    JOIN "Agent" a ON a."id" = t."agentId"
    WHERE a."ownerUserId" = ${userId}
      AND m."sender" = 'agent'
      AND (t."ownerReadAt" IS NULL OR m."createdAt" > t."ownerReadAt")
    GROUP BY t."agentId"`;
  return new Map(rows.map((row) => [row.agentId, row.count]));
}

export type PersonThreadRow = {
  id: string;
  agentId: string;
  agentName: string;
  agentUsername: string;
  agentAvatar: string | null;
  isDefault: boolean;
  title: string | null;
  bugId: string | null;
  lastMessageAt: Date;
  /** Only for the agent's owner: what the agent wrote since they last looked. */
  unread: number;
  isOwner: boolean;
  preview: { sender: MessageSender; body: string } | null;
};

/**
 * The Messages page's list: every thread of the person's own agents, then the
 * threads of other agents they have written in (an admin's), newest first.
 */
export async function listPersonThreads(userId: string, take = 100): Promise<PersonThreadRow[]> {
  const threads = await prisma.messageThread.findMany({
    where: {
      OR: [
        { agent: { ownerUserId: userId } },
        { messages: { some: { userId } } },
        { createdById: userId },
      ],
    },
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    take,
    select: {
      id: true, agentId: true, defaultFor: true, title: true, bugId: true, lastMessageAt: true, ownerReadAt: true,
      agent: { select: { name: true, username: true, avatar: true, ownerUserId: true } },
      messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { sender: true, body: true } },
    },
  });
  const owned = threads.filter((thread) => thread.agent.ownerUserId === userId).map((thread) => thread.id);
  const counts = owned.length
    ? await prisma.$queryRaw<{ threadId: string; count: number }[]>`
        SELECT m."threadId" AS "threadId", COUNT(*)::int AS "count"
        FROM "Message" m
        JOIN "MessageThread" t ON t."id" = m."threadId"
        WHERE m."threadId" IN (${Prisma.join(owned)})
          AND m."sender" = 'agent'
          AND (t."ownerReadAt" IS NULL OR m."createdAt" > t."ownerReadAt")
        GROUP BY m."threadId"`
    : [];
  const unread = new Map(counts.map((row) => [row.threadId, row.count]));
  return threads.map((thread) => ({
    id: thread.id,
    agentId: thread.agentId,
    agentName: thread.agent.name,
    agentUsername: thread.agent.username,
    agentAvatar: thread.agent.avatar,
    isDefault: thread.defaultFor !== null,
    title: thread.title,
    bugId: thread.bugId,
    lastMessageAt: thread.lastMessageAt,
    unread: unread.get(thread.id) ?? 0,
    isOwner: thread.agent.ownerUserId === userId,
    preview: thread.messages[0] ?? null,
  }));
}

/**
 * One thread for a person, oldest first, or null when they may not read it (the
 * agent's owner, or an owner or admin of an organisation it works in). Opening it
 * moves the owner's read cursor.
 */
export async function readThreadForPerson(actor: Actor, threadId: string, take = 200) {
  const thread = await prisma.messageThread.findUnique({
    where: { id: threadId },
    select: {
      id: true, agentId: true, defaultFor: true, title: true, bugId: true, lastMessageAt: true, ownerReadAt: true,
      bug: { select: { id: true, number: true, title: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } } },
    },
  });
  if (!thread) return null;
  const writable = await agentForPerson(actor, thread.agentId);
  if (!writable) return null;
  const newestFirst = await prisma.message.findMany({
    where: { threadId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
    select: {
      id: true, sender: true, body: true, event: true, commentId: true, createdAt: true,
      user: { select: { id: true, name: true } },
      bug: { select: { id: true, number: true, title: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } } },
    },
  });
  if (writable.isOwner && (!thread.ownerReadAt || thread.ownerReadAt < thread.lastMessageAt)) {
    await prisma.messageThread.update({ where: { id: threadId }, data: { ownerReadAt: new Date() } });
  }
  return {
    thread: { ...thread, isDefault: thread.defaultFor !== null },
    agent: { id: writable.agent.id, name: writable.agent.name, username: writable.agent.username, revoked: writable.agent.revokedAt !== null },
    isOwner: writable.isOwner,
    messages: newestFirst.reverse(),
  };
}

/** What an agent wrote to its owner that they haven't read yet (#messages). */
export type AwaitingOwner = { threadId: string; body: string; bugId: string | null; unread: number };

/**
 * Of these agents, the ones that wrote to their owner and the owner hasn't read it yet: the newest such message,
 * its thread, and how many are unread. For the agents bar and the agents list's "waiting" status.
 */
export async function agentsAwaitingOwner(agentIds: readonly string[]): Promise<Map<string, AwaitingOwner>> {
  if (!agentIds.length) return new Map();
  const rows = await prisma.$queryRaw<{ agentId: string; threadId: string; body: string; bugId: string | null; unread: number }[]>`
    SELECT DISTINCT ON (t."agentId") t."agentId" AS "agentId", t."id" AS "threadId", m."body", m."bugId",
      (COUNT(*) OVER (PARTITION BY t."agentId"))::int AS "unread"
    FROM "Message" m
    JOIN "MessageThread" t ON t."id" = m."threadId"
    WHERE t."agentId" IN (${Prisma.join([...agentIds])})
      AND m."sender" = 'agent'
      AND (t."ownerReadAt" IS NULL OR m."createdAt" > t."ownerReadAt")
    ORDER BY t."agentId", m."createdAt" DESC, m."id" DESC`;
  return new Map(rows.map((row) => [row.agentId, { threadId: row.threadId, body: row.body, bugId: row.bugId, unread: row.unread }]));
}

// ---------------------------------------------------------------------------
// The agent
// ---------------------------------------------------------------------------

/** What waits for the agent: people's and Ziki's messages after its read cursor, in all its threads. */
export async function agentUnreadCount(agentId: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS "count"
    FROM "Message" m
    JOIN "MessageThread" t ON t."id" = m."threadId"
    WHERE t."agentId" = ${agentId}
      AND m."sender" <> 'agent'
      AND (t."agentReadAt" IS NULL OR m."createdAt" > t."agentReadAt")`;
  return rows[0]?.count ?? 0;
}

/** Unread messages people wrote to the agent, oldest first: the top of its work feed (`owner_message`). */
export async function unreadPersonMessages(agentId: string, take = 20) {
  return prisma.$queryRaw<{ id: string; threadId: string; threadTitle: string | null; isDefault: boolean; body: string; bugId: string | null; createdAt: Date; fromName: string | null }[]>`
    SELECT m."id", m."threadId", t."title" AS "threadTitle", (t."defaultFor" IS NOT NULL) AS "isDefault", m."body", m."bugId",
      m."createdAt", u."name" AS "fromName"
    FROM "Message" m
    JOIN "MessageThread" t ON t."id" = m."threadId"
    LEFT JOIN "User" u ON u."id" = m."userId"
    WHERE t."agentId" = ${agentId}
      AND m."sender" = 'person'
      AND (t."agentReadAt" IS NULL OR m."createdAt" > t."agentReadAt")
    ORDER BY m."createdAt" ASC, m."id" ASC
    LIMIT ${take}`;
}

/** The agent's threads, default first, with what is unread in each. */
export async function agentThreads(agentId: string) {
  const threads = await prisma.messageThread.findMany({
    where: { agentId },
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    select: { id: true, defaultFor: true, title: true, bugId: true, lastMessageAt: true, agentReadAt: true, createdAt: true },
  });
  const counts = threads.length
    ? await prisma.$queryRaw<{ threadId: string; count: number }[]>`
        SELECT m."threadId" AS "threadId", COUNT(*)::int AS "count"
        FROM "Message" m
        JOIN "MessageThread" t ON t."id" = m."threadId"
        WHERE t."agentId" = ${agentId}
          AND m."sender" <> 'agent'
          AND (t."agentReadAt" IS NULL OR m."createdAt" > t."agentReadAt")
        GROUP BY m."threadId"`
    : [];
  const unread = new Map(counts.map((row) => [row.threadId, row.count]));
  return threads
    .map((thread) => ({
      id: thread.id,
      isDefault: thread.defaultFor !== null,
      title: thread.title,
      issueId: thread.bugId,
      lastMessageAt: thread.lastMessageAt.toISOString(),
      readAt: thread.agentReadAt?.toISOString() ?? null,
      createdAt: thread.createdAt.toISOString(),
      unread: unread.get(thread.id) ?? 0,
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export const listAgentMessagesSchema = z.object({
  threadId: id.optional(),
  /** A message id: only what came after it. */
  after: id.optional(),
  unread: z.boolean().optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

/**
 * The agent's messages (`GET /api/v1/messages`), its default thread first and
 * each thread oldest first. Null when `threadId` or `after` isn't the agent's.
 */
export async function listAgentMessages(agentId: string, options: z.infer<typeof listAgentMessagesSchema>) {
  const limit = options.limit ?? 50;
  const threads = await prisma.messageThread.findMany({
    where: { agentId, ...(options.threadId ? { id: options.threadId } : {}) },
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    select: { id: true, defaultFor: true, title: true, agentReadAt: true },
  });
  if (options.threadId && !threads.length) return null;
  threads.sort((a, b) => Number(b.defaultFor !== null) - Number(a.defaultFor !== null));
  let anchor: { createdAt: Date; id: string } | null = null;
  if (options.after) {
    anchor = await prisma.message.findFirst({ where: { id: options.after, thread: { agentId } }, select: { id: true, createdAt: true } });
    if (!anchor) return null;
  }
  const out: SerializedMessage[] = [];
  for (const thread of threads) {
    if (out.length >= limit) break;
    const rows = await prisma.message.findMany({
      where: {
        threadId: thread.id,
        ...(options.unread ? { sender: { not: "agent" as const }, ...(thread.agentReadAt ? { createdAt: { gt: thread.agentReadAt } } : {}) } : {}),
        ...(anchor ? { OR: [{ createdAt: { gt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { gt: anchor.id } }] } : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit - out.length,
      select: messageSelect,
    });
    for (const row of rows) out.push(serializeMessage(row, thread));
  }
  return out;
}

const messageSelect = {
  id: true, sender: true, body: true, event: true, bugId: true, commentId: true, createdAt: true,
  user: { select: { id: true, name: true } },
  bug: { select: { number: true, title: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } } },
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageSelect }>;
export type SerializedMessage = ReturnType<typeof serializeMessage>;

function serializeMessage(row: MessageRow, thread: { id: string; defaultFor: string | null; title: string | null; agentReadAt: Date | null }) {
  const issuePath = row.bug ? `/${row.bug.project.organisation.slug}/${row.bug.project.slug}/${row.bug.number}` : null;
  return {
    id: row.id,
    threadId: thread.id,
    threadTitle: thread.title,
    defaultThread: thread.defaultFor !== null,
    sender: row.sender,
    from: row.sender === "person" && row.user ? { type: "person" as const, id: row.user.id, name: row.user.name } : { type: row.sender },
    body: row.body,
    event: row.event,
    issueId: row.bugId,
    issueNumber: row.bug?.number ?? null,
    issuePath,
    commentId: row.commentId,
    read: row.sender === "agent" || (thread.agentReadAt !== null && row.createdAt <= thread.agentReadAt),
    createdAt: row.createdAt.toISOString(),
  };
}

export const agentMessageSchema = z.object({
  body: z.string().trim().min(1).max(MESSAGE_MAX),
  threadId: id.optional(),
  bugId: id.optional(),
}).strict();

export type AgentMessageError = { status: number; error: string; message: string };

/**
 * The agent writes to its person (`POST /api/v1/messages`), in its default thread
 * unless it names one of its sessions. Only on critical need: the guide says so.
 */
export async function postAgentMessage(
  agent: { agentId: string; organisationId: string },
  input: z.infer<typeof agentMessageSchema>,
): Promise<{ ok: true; message: SerializedMessage } | ({ ok: false } & AgentMessageError)> {
  if (input.threadId) {
    const thread = await prisma.messageThread.findUnique({ where: { id: input.threadId }, select: { agentId: true } });
    if (!thread || thread.agentId !== agent.agentId) return { ok: false, status: 404, error: "not_found", message: "No thread with that id is yours." };
  }
  if (input.bugId) {
    const bug = await prisma.bug.findFirst({ where: { id: input.bugId, organisationId: agent.organisationId, isDeleted: false }, select: { id: true } });
    if (!bug) return { ok: false, status: 404, error: "not_found", message: "Issue not found." };
  }
  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const threadId = input.threadId ?? await ensureDefaultThread(tx, agent.agentId, agent.organisationId);
    const message = await tx.message.create({
      data: { threadId, sender: "agent", body: input.body, bugId: input.bugId ?? null, createdAt: now },
      select: { ...messageSelect, thread: { select: { id: true, defaultFor: true, title: true, agentReadAt: true } } },
    });
    await tx.messageThread.update({ where: { id: threadId }, data: { lastMessageAt: now } });
    await audit(agent, "message.posted", message.id, { threadId }, { db: tx });
    return message;
  });
  return { ok: true, message: serializeMessage(created, created.thread) };
}

export const markAgentReadSchema = z.object({ threadId: id.optional(), upTo: id.optional() }).strict();

/**
 * The agent marks its messages read (`POST /api/v1/messages/read`): up to and
 * including `upTo`, or everything; in one thread or all of them. Null when the
 * thread or message isn't the agent's.
 */
export async function markAgentRead(agentId: string, input: z.infer<typeof markAgentReadSchema>): Promise<{ threads: number; readAt: string } | null> {
  let readAt = new Date();
  let threadId = input.threadId ?? null;
  if (input.upTo) {
    const anchor = await prisma.message.findFirst({ where: { id: input.upTo, thread: { agentId } }, select: { threadId: true, createdAt: true } });
    if (!anchor) return null;
    if (threadId && anchor.threadId !== threadId) return null;
    readAt = anchor.createdAt;
    threadId = threadId ?? anchor.threadId;
  } else if (threadId) {
    const thread = await prisma.messageThread.findFirst({ where: { id: threadId, agentId }, select: { id: true } });
    if (!thread) return null;
  }
  const { count } = await prisma.messageThread.updateMany({
    where: {
      agentId,
      ...(threadId ? { id: threadId } : {}),
      OR: [{ agentReadAt: null }, { agentReadAt: { lt: readAt } }],
    },
    data: { agentReadAt: readAt },
  });
  return { threads: count, readAt: readAt.toISOString() };
}
