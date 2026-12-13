import { DEFAULT_BUG_TEMPLATE, DEFAULT_TEMPLATE_TYPE } from "./issue-templates";

/** The ticket types an organisation starts with. Plain data, so the fixtures loader can read it too (lib/issue-types.ts). */

export const DEFAULT_ISSUE_TYPES = [
  { name: "Marketing", description: "Marketing and promotion related tasks" },
  { name: "Design", description: "UI/UX and visual design tasks" },
  { name: "Bug", description: "Something that doesn't behave as it should" },
  { name: "Feature", description: "New functionality" },
  { name: "Chore", description: "Routine upkeep that changes nothing people see" },
  { name: "Refactoring", description: "Reshaping the code without changing what it does" },
  { name: "Technical Debt", description: "Clearing up earlier shortcuts" },
  { name: "Spike", description: "A time-boxed investigation to answer a question" },
  { name: "Task", description: "A piece of work that fits no other type" },
  { name: "Documentation", description: "Writing or correcting documentation" },
  { name: "Test", description: "Adding or repairing tests" },
  { name: "Performance", description: "Making something faster or lighter" },
  { name: "Infrastructure", description: "Servers, deployment, builds and tooling" },
  { name: "Incident", description: "An unplanned outage or disruption" },
  { name: "Problem", description: "Finding and fixing the cause behind incidents" },
] as const;

/**
 * The categories every organisation has (#category-access), made with its first types and by the migration that
 * added them. Security is the security type: seen only by who may see it (lib/category-access.ts).
 */
export const CATEGORY_TYPES = [
  { name: "General", description: "Anything that fits no other type", security: false },
  { name: "Security", description: "Security problems: seen only by people allowed security work", security: true },
  { name: "Enhancement", description: "Making something that exists work better", security: false },
  { name: "Support", description: "Questions and help for people using the product", security: false },
] as const;

/** The type work gets when none is given (an agent filing without `typeId`). */
export const FALLBACK_TYPE_NAME = "General";

/** Whether these are all category types: the organisation hasn't been given its default types yet. */
export function defaultTypesMissing(names: readonly string[]): boolean {
  const categories = new Set<string>(CATEGORY_TYPES.map((type) => type.name.toLowerCase()));
  return names.every((name) => categories.has(name.toLowerCase()));
}

/** The types an organisation with these still needs: the defaults when it has none of its own, and any missing category. */
export function missingIssueTypes(names: readonly string[]) {
  const have = new Set(names.map((name) => name.toLowerCase()));
  return [
    ...(defaultTypesMissing(names) ? DEFAULT_ISSUE_TYPES.map((item) => ({ ...item, security: false, template: item.name === DEFAULT_TEMPLATE_TYPE ? DEFAULT_BUG_TEMPLATE : null })) : []),
    ...CATEGORY_TYPES.map((item) => ({ ...item, template: null })),
  ]
    .filter((item) => !have.has(item.name.toLowerCase()))
    // The Security type is the security track's (#security-track).
    .map((item) => ({ ...item, track: item.security ? ("security" as const) : ("product" as const), isActive: true }));
}
