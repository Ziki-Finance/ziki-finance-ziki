import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BUG_TEMPLATE, DEFAULT_TEMPLATE_TYPE, TEMPLATE_MAX } from "@/lib/issue-templates";
import type { AppRole } from "@/lib/roles";
import { isAdmin } from "@/lib/roles";
import { isOrganisationAdminRole } from "@/lib/agents/membership";
import { currentOrganisationIdFor } from "@/lib/organisation-context";

export const DEFAULT_ISSUE_TYPES = [
  { name: "Marketing", description: "Marketing and promotion related tasks" },
  { name: "Design", description: "UI/UX and visual design tasks" },
  { name: "Fix", description: "Issue fixes and defect resolutions" },
  { name: "Feat", description: "New features and enhancements" },
] as const;

/**
 * The categories every organisation has (#category-access), made with its first types and by the migration that
 * added them. Security is the security type: seen only by who may see it (lib/category-access.ts).
 */
export const CATEGORY_TYPES = [
  { name: "General", description: "Anything that fits no other type", security: false },
  { name: "Security", description: "Security problems: seen only by people allowed security work", security: true },
  { name: "Improvement", description: "Making something that exists work better", security: false },
  { name: "Support", description: "Questions and help for people using the product", security: false },
] as const;

/** The type work gets when none is given (an agent filing without `typeId`). */
export const FALLBACK_TYPE_NAME = "General";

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
 * Makes sure an organisation has its types: the defaults (Marketing, Design, Fix, Feat) when it has none yet, and the
 * category types (General, Security, Improvement, Support) whenever one of them is missing.
 */
export async function ensureDefaultIssueTypes(organisationId: string): Promise<void> {
  const existing = await prisma.issueType.findMany({ where: { organisationId, ...PRODUCT_TRACK }, select: { name: true } });
  const names = new Set(existing.map((type) => type.name.toLowerCase()));
  const wanted = [
    ...(existing.length === 0
      ? DEFAULT_ISSUE_TYPES.map((item) => ({ ...item, security: false, template: item.name === DEFAULT_TEMPLATE_TYPE ? DEFAULT_BUG_TEMPLATE : null }))
      : []),
    ...CATEGORY_TYPES.map((item) => ({ ...item, template: null })),
  ].filter((item) => !names.has(item.name.toLowerCase()));
  for (const item of wanted) {
    await prisma.issueType.upsert({
      where: { organisationId_name: { organisationId, name: item.name } },
      update: {},
      create: {
        organisationId,
        name: item.name,
        description: item.description,
        template: item.template,
        security: item.security,
        // The Security type is the security track's (#security-track).
        track: item.security ? "security" : "product",
        isActive: true,
      },
    });
  }
}

