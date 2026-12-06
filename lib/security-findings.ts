import type { Prisma, PrismaClient, SecuritySeverity } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canSeeType, securityTypeIds, type CategoryViewer } from "@/lib/category-access";

export { SECURITY_SEVERITIES, SEVERITY_GUIDE, SEVERITY_LABEL, isSecuritySeverity } from "@/lib/security-severity";

/**
 * Security findings (#security-findings, #category-access).
 *
 * A security report is filed like any other idea, in the organisation's Security type, with its real title and
 * description. Who may see it is the type's rule (lib/category-access.ts): owners and admins, every member the
 * Security type wasn't turned off for, agents cleared for security work, and the person who reported it. Everyone
 * else doesn't see it at all, in any list, count, search or route.
 *
 * `SecurityFinding` holds what only security work has: its severity, its verifications and the security check it
 * came from. Its own copy of the text is from before the text moved onto the work, kept until a later cleanup.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export type FindingAccessFields = { organisationId: string; reporterId: string };

/** Whether the viewer may see security work in the organisation: the Security type's rule. */
async function seesSecurityWork(viewer: CategoryViewer, organisationId: string, db: Db): Promise<boolean> {
  if (viewer.all) return true;
  const ids = await securityTypeIds(organisationId, db);
  return ids.every((typeId) => canSeeType(viewer, typeId));
}

/** Whether a viewer may see a finding: the Security type's rule, or they reported it. */
export async function canViewFinding(finding: FindingAccessFields, viewer: CategoryViewer, db: Db = prisma): Promise<boolean> {
  if (!viewer.all && viewer.reporterId && viewer.reporterId === finding.reporterId) return true;
  return seesSecurityWork(viewer, finding.organisationId, db);
}

/** The findings a viewer may see in an organisation (for the Security pages): all of them, or the ones they reported. */
export async function findingAccessWhere(viewer: CategoryViewer, organisationId: string, db: Db = prisma): Promise<Prisma.SecurityFindingWhereInput> {
  if (await seesSecurityWork(viewer, organisationId, db)) return {};
  return !viewer.all && viewer.reporterId ? { reporterId: viewer.reporterId } : { id: { in: [] } };
}

const findingSelect = {
  id: true,
  organisationId: true,
  reporterId: true,
  severity: true,
} satisfies Prisma.SecurityFindingSelect;

export type FindingRow = Prisma.SecurityFindingGetPayload<{ select: typeof findingSelect }>;

export async function findingForBug(bugId: string, db: Db = prisma): Promise<FindingRow | null> {
  return db.securityFinding.findUnique({ where: { bugId }, select: findingSelect });
}

export async function findingForIdea(ideaId: string, db: Db = prisma): Promise<FindingRow | null> {
  return db.securityFinding.findUnique({ where: { ideaId }, select: findingSelect });
}

export type NewFinding = {
  organisationId: string;
  projectId: string;
  ideaId: string;
  reporterId: string;
  severity: SecuritySeverity;
  title: string;
  summary?: string | null;
  description: string;
};

/** Stores what is particular to a new security report (its severity), next to its idea. */
export async function createFinding(db: Db, input: NewFinding): Promise<{ id: string }> {
  return db.securityFinding.create({
    data: {
      organisationId: input.organisationId,
      projectId: input.projectId,
      ideaId: input.ideaId,
      reporterId: input.reporterId,
      severity: input.severity,
      title: input.title,
      summary: input.summary ?? null,
      description: input.description,
    },
    select: { id: true },
  });
}

/** How long a fixed finding took, from report to Live, in whole days (at least 0). */
export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000)));
}
