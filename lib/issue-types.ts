import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { TEMPLATE_MAX } from "@/lib/issue-templates";
import { missingIssueTypes } from "@/lib/default-issue-types";
import type { AppRole } from "@/lib/roles";
import { isAdmin } from "@/lib/roles";
import { isOrganisationAdminRole } from "@/lib/agents/membership";
import { currentOrganisationIdFor } from "@/lib/organisation-context";

export { CATEGORY_TYPES, DEFAULT_ISSUE_TYPES, defaultTypesMissing, FALLBACK_TYPE_NAME } from "@/lib/default-issue-types";

export const issueTypeInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Type name must be at least 2 characters")
    .max(50, "Type name must be at most 50 characters"),
  description: z.string().trim().max(300).optional().nullable(),
  template: z
    .string()
    .max(TEMPLATE_MAX, `Keep the template to ${TEMPLATE_MAX} characters or fewer`)
    .optional()
    .nullable(),
  isActive: z.boolean().optional().default(true),
});

export type IssueTypeInput = z.infer<typeof issueTypeInputSchema>;

export {
  issueTypeBadgeClass,
  getIssueTypeBadgeClass,
} from "./issue-type-styles";

/**
 * Checks whether an issue type can be safely deleted.
 * Types in use cannot be deleted without handling existing issues.
 */
export function canDeleteIssueType(bugCount: number): {
  allowed: boolean;
  reason?: string;
} {
  if (bugCount > 0) {
    return {
      allowed: false,
      reason: `Cannot delete type because it is in use by ${bugCount} issue${bugCount === 1 ? "" : "s"}. Deactivate it instead.`,
    };
  }
  return { allowed: true };
}

export type IssueTypeScope =
  | { ok: true; organisationId: string; organisationName: string; userId: string }
  | { ok: false; forbidden: boolean; error: string };

/**
 * The organisation whose issue types this person may change.
 * Site admins and the organisation's owners and admins may.
 */
export async function issueTypeScopeFor(user: {
  id: string;
  role?: AppRole | null;
}): Promise<IssueTypeScope> {
  const organisationId = await currentOrganisationIdFor(user.id);
  if (!organisationId) {
    return {
      ok: false,
      forbidden: false,
      error: "Open an organisation before managing issue types.",
    };
  }

  const [organisation, membership] = await Promise.all([
    prisma.organisation.findUnique({ where: { id: organisationId }, select: { id: true, name: true } }),
    prisma.membership.findUnique({
      where: { organisationId_userId: { organisationId, userId: user.id } },
      select: { role: true },
    }),
  ]);
  if (!organisation) {
    return {
      ok: false,
      forbidden: false,
      error: "The selected organisation no longer exists.",
    };
  }
  const allowed = isAdmin(user.role) || isOrganisationAdminRole(membership?.role, user.role);
  if (!allowed) {
    return {
      ok: false,
      forbidden: true,
      error: "Only organisation admins may manage issue types.",
    };
  }
  return { ok: true, organisationId, organisationName: organisation.name, userId: user.id };
}

/**
 * Makes sure an organisation has its types: the defaults (Marketing, Design, Bug, Feature, …) when it has none of its own yet, and the
 * category types (General, Security, Enhancement, Support) whenever one of them is missing.
 */
export async function ensureDefaultIssueTypes(organisationId: string): Promise<void> {
  const existing = await prisma.issueType.findMany({ where: { organisationId, ...PRODUCT_TRACK }, select: { name: true } });
  for (const item of missingIssueTypes(existing.map((type) => type.name))) {
    await prisma.issueType.upsert({
      where: { organisationId_name: { organisationId, name: item.name } },
      update: {},
      create: { organisationId, ...item },
    });
  }
}
