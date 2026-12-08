import "server-only";
import { cache } from "react";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isOrganisationAdmin } from "@/lib/organisation-role";
import { isSuperAdmin, type AppRole } from "@/lib/roles";
import { ensureDefaultIssueTypes, FALLBACK_TYPE_NAME } from "@/lib/issue-types";
import { PRODUCT_TRACK } from "@/lib/marketing/track";

/**
 * Who may see which categories of work (#category-access).
 *
 * Every idea and issue has a type (Fix, Feat, Security, Marketing, …): that is its category. An organisation's owners
 * and admins (and the site super admin) see every type. Each member sees every type except the ones an owner or
 * admin turned off on the member's page (`Membership.hiddenTypeIds`). Everyone else, a project-only contributor or
 * a public visitor, sees every type except security work.
 *
 * An agent sees what its owner sees as a member of the organisation. An agent whose owner isn't a member sees every
 * type except security work, unless an owner or admin cleared it for security work (`AgentActivation.securityCleared`);
 * clearing also gives a member's agent security work its owner was turned off for.
 *
 * Work someone may not see is gone for them, not shown as a placeholder: the lists, counts, search, detail pages
 * (404), comments and attachments read through `scopedPrisma`, which adds `issueAccessWhere`/`ideaAccessWhere` to
 * every read of ideas and issues. People always see the work they reported themselves.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export type CategoryViewer =
  | { all: true }
  | { all: false; hiddenTypeIds: string[]; reporterId: string | null };

export const EVERY_CATEGORY: CategoryViewer = { all: true };

/** Whether a member starts with every type, security work included (Mark, 6 Dec: "on for all members by default"). */
export const MEMBERS_SEE_SECURITY_BY_DEFAULT = true;

/** The organisation's security types (normally one), by id. */
export async function securityTypeIds(organisationId: string, db: Db = prisma): Promise<string[]> {
  const rows = await db.issueType.findMany({ where: { organisationId, security: true }, select: { id: true } });
  return rows.map((row) => row.id);
}

/**
 * The organisation's Security type, the one security findings are filed in, made if it is missing (an organisation
 * that hasn't read its types since the category types came in).
 */
export async function securityTypeIdFor(organisationId: string, db: Db = prisma): Promise<string> {
  const found = await db.issueType.findFirst({
    where: { organisationId, security: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (found) return found.id;
  const made = await db.issueType.upsert({
    where: { organisationId_name: { organisationId, name: "Security" } },
    update: { security: true, track: "security" },
    create: { organisationId, name: "Security", description: "Security problems: seen only by people allowed security work", security: true, track: "security", isActive: true },
    select: { id: true },
  });
  return made.id;
}

/** The organisation's fallback type (General), made if it is missing. */
export async function fallbackTypeId(organisationId: string, db: Db = prisma): Promise<string> {
  const found = await db.issueType.findFirst({ where: { organisationId, ...PRODUCT_TRACK, name: FALLBACK_TYPE_NAME }, select: { id: true } });
  if (found) return found.id;
  await ensureDefaultIssueTypes(organisationId);
  const made = await db.issueType.findFirstOrThrow({ where: { organisationId, ...PRODUCT_TRACK, name: FALLBACK_TYPE_NAME }, select: { id: true } });
  return made.id;
}

function restricted(hiddenTypeIds: string[], reporterId: string | null): CategoryViewer {
  return hiddenTypeIds.length === 0 ? EVERY_CATEGORY : { all: false, hiddenTypeIds: [...new Set(hiddenTypeIds)], reporterId };
}

/** What a person sees of one organisation's work. Null user: a public visitor. */
export const categoryViewerFor = cache(async (
  user: { id: string; role?: AppRole | null } | null,
  organisationId: string | null,
): Promise<CategoryViewer> => {
  if (user && isSuperAdmin(user.role)) return EVERY_CATEGORY;
  if (!organisationId) return EVERY_CATEGORY;
  const membership = user
    ? await prisma.membership.findUnique({
        where: { organisationId_userId: { organisationId, userId: user.id } },
        select: { role: true, hiddenTypeIds: true },
      })
    : null;
  if (membership) {
    if (isOrganisationAdmin(membership.role, user?.role)) return EVERY_CATEGORY;
    return restricted(membership.hiddenTypeIds, user?.id ?? null);
  }
  return restricted(await securityTypeIds(organisationId), user?.id ?? null);
});

/** What a person sees, from their id alone (null: a public visitor). */
export async function categoryViewerForUserId(userId: string | null, organisationId: string | null): Promise<CategoryViewer> {
  const user = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } }) : null;
  return categoryViewerFor(user ? { id: user.id, role: user.role as AppRole } : null, organisationId);
}

/** Which of these issues a scoped client can see (for the issues a page names: links, duplicates, …). */
export async function visibleIssueIds(db: PrismaClient, ids: ReadonlyArray<string | null | undefined>): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return new Set();
  const rows = await db.bug.findMany({ where: { id: { in: wanted } }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

/** Which of these ideas a scoped client can see. */
export async function visibleIdeaIds(db: PrismaClient, ids: ReadonlyArray<string | null | undefined>): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return new Set();
  const rows = await db.idea.findMany({ where: { id: { in: wanted } }, select: { id: true } });
  return new Set(rows.map((row) => row.id));
}

/** What an agent sees of the organisation it works in. */
export async function agentCategoryViewer(
  agent: { agentId: string; ownerId: string; organisationId: string },
  db: Db = prisma,
): Promise<CategoryViewer> {
  const [membership, activation, owner] = await Promise.all([
    db.membership.findUnique({
      where: { organisationId_userId: { organisationId: agent.organisationId, userId: agent.ownerId } },
      select: { role: true, hiddenTypeIds: true },
    }),
    db.agentActivation.findUnique({
      where: { agentId_organisationId: { agentId: agent.agentId, organisationId: agent.organisationId } },
      select: { securityCleared: true },
    }),
    db.user.findUnique({ where: { id: agent.ownerId }, select: { role: true } }),
  ]);
  if (isSuperAdmin(owner?.role) || (membership && isOrganisationAdmin(membership.role))) return EVERY_CATEGORY;
  let hidden = membership ? membership.hiddenTypeIds : await securityTypeIds(agent.organisationId, db);
  if (activation?.securityCleared) {
    const security = new Set(await securityTypeIds(agent.organisationId, db));
    hidden = hidden.filter((id) => !security.has(id));
  }
  return restricted(hidden, agent.ownerId);
}

export type AgentAccess = { viewer: CategoryViewer; db: PrismaClient };

const agentAccessByRequest = new WeakMap<object, Promise<AgentAccess>>();

/**
 * The one access rule for every agent route (#category-access): what the agent sees (`viewer`, for checks on one piece
 * of work) and the database client that reads only that (`db`, for lists, counts, search, feeds and detail reads).
 * Lists and detail reads both go through `db`, so an item an agent can open is in its lists, and the reverse. Kept per
 * request (the agent's context object), so a route reads the owner's membership once.
 */
export function agentAccess(agent: { agentId: string; ownerId: string; organisationId: string }): Promise<AgentAccess> {
  let access = agentAccessByRequest.get(agent);
  if (!access) {
    access = agentCategoryViewer(agent).then((viewer) => ({ viewer, db: scopedPrisma(viewer) }));
    agentAccessByRequest.set(agent, access);
    access.catch(() => agentAccessByRequest.delete(agent));
  }
  return access;
}

/** Whether the viewer may see (and so file or move work into) a type. Untyped work is visible to everyone. */
export function canSeeType(viewer: CategoryViewer, typeId: string | null | undefined): boolean {
  if (viewer.all || !typeId) return true;
  return !viewer.hiddenTypeIds.includes(typeId);
}

/** Whether the viewer may see one piece of work. */
export function canSeeWork(viewer: CategoryViewer, work: { typeId: string | null; reporterId?: string | null }): boolean {
  if (viewer.all) return true;
  if (viewer.reporterId && work.reporterId === viewer.reporterId) return true;
  return canSeeType(viewer, work.typeId);
}

function accessWhere(viewer: CategoryViewer) {
  if (viewer.all) return null;
  return {
    OR: [
      { typeId: null },
      { typeId: { notIn: viewer.hiddenTypeIds } },
      ...(viewer.reporterId ? [{ reporterId: viewer.reporterId }] : []),
    ],
  };
}

/** The issues the viewer may see. */
export function issueAccessWhere(viewer: CategoryViewer): Prisma.BugWhereInput {
  return accessWhere(viewer) ?? {};
}

/** The ideas the viewer may see. */
export function ideaAccessWhere(viewer: CategoryViewer): Prisma.IdeaWhereInput {
  return accessWhere(viewer) ?? {};
}

/**
 * The events a viewer may see (the agent event feed): an event about an issue or idea they may not see is left out.
 * The caller keeps its cursor from the rows it read, so a hidden event is passed over, not read again.
 */
export async function visibleEvents<T extends { bugId: string | null; payload: unknown }>(viewer: CategoryViewer, rows: T[]): Promise<T[]> {
  if (viewer.all || rows.length === 0) return rows;
  const ideaOf = (row: T): string | null => {
    const payload = row.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    const ideaId = (payload as Record<string, unknown>).ideaId;
    return typeof ideaId === "string" ? ideaId : null;
  };
  const db = scopedPrisma(viewer);
  const [issues, ideas] = await Promise.all([visibleIssueIds(db, rows.map((row) => row.bugId)), visibleIdeaIds(db, rows.map(ideaOf))]);
  return rows.filter((row) => {
    if (row.bugId && !issues.has(row.bugId)) return false;
    const ideaId = ideaOf(row);
    return !ideaId || ideas.has(ideaId);
  });
}

const READS = new Set(["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "count", "aggregate", "groupBy"]);

type WhereArgs = { where?: Record<string, unknown> };

function withAccess<A>(args: A, condition: Record<string, unknown> | null): A {
  if (!condition) return args;
  const holder = (args ?? {}) as WhereArgs;
  const where = holder.where ?? {};
  const existing = where.AND === undefined ? [] : Array.isArray(where.AND) ? where.AND : [where.AND];
  return { ...holder, where: { ...where, AND: [...existing, condition] } } as A;
}

/**
 * The database client for one viewer: every read of ideas and issues (find, count, group, aggregate) leaves out the
 * work they may not see, so a hidden issue is missing from lists and counts and its detail page is a 404.
 * Writes are unchanged; the routes that write check `canSeeWork` first.
 */
export function scopedPrisma(viewer: CategoryViewer): PrismaClient {
  const condition = accessWhere(viewer);
  if (!condition) return prisma;
  const scope = {
    async $allOperations({ operation, args, query }: { operation: string; args: unknown; query: (args: unknown) => Promise<unknown> }) {
      return query(READS.has(operation) ? withAccess(args, condition) : args);
    },
  };
  return prisma.$extends({ name: "category-access", query: { bug: scope, idea: scope } }) as unknown as PrismaClient;
}
