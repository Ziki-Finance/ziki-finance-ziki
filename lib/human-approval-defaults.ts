/**
 * The human approval gate's kinds, labels and default rules (#human-approval-gate). Client-safe: shared between the
 * server, the settings forms and the lists that show a held idea.
 *
 * An idea or issue needs human approval of one kind, or none. Every idea an agent files judges it against the rules: the
 * defaults below, always in force, then the organisation's own rules, then the project's. The list of kinds can grow:
 * add the value to the `HumanApprovalKind` enum (in its own migration), here, and to its default rule.
 */

export const HUMAN_APPROVAL_KINDS = ["design_change", "new_feature", "other"] as const;
export type HumanApprovalKindValue = (typeof HUMAN_APPROVAL_KINDS)[number];

/** What a verdict says: a kind, or `none` when the idea needs no human approval. */
export const HUMAN_APPROVAL_JUDGEMENTS = ["none", ...HUMAN_APPROVAL_KINDS] as const;
export type HumanApprovalJudgement = (typeof HUMAN_APPROVAL_JUDGEMENTS)[number];

/** Each kind in a word or two. */
export const HUMAN_APPROVAL_KIND_NAMES: Record<HumanApprovalKindValue, string> = {
  design_change: "Design change",
  new_feature: "New feature",
  other: "Other",
};

/** The one label a held idea or issue shows: "Needs human approval · Design change". */
export function humanApprovalLabel(kind: HumanApprovalKindValue): string {
  return `Needs human approval · ${HUMAN_APPROVAL_KIND_NAMES[kind]}`;
}

export function isHumanApprovalKind(value: unknown): value is HumanApprovalKindValue {
  return typeof value === "string" && (HUMAN_APPROVAL_KINDS as readonly string[]).includes(value);
}

/** The default rule for each kind: always in force, whatever the organisation and project add. */
export const DEFAULT_HUMAN_APPROVAL_RULES: Record<HumanApprovalKindValue, string> = {
  design_change:
    "Changes the look and feel: layout, navigation, colours, typography or the default tab or screen, or adds or removes visible UI beyond a small fix.",
  new_feature: "Adds a capability the product doesn't have yet, or changes the product's direction or a core user flow.",
  other:
    "Anything destructive or hard to undo (data deletion, migrations that drop data), or that touches security, authentication, login, permissions, payments or billing.",
};

export const NO_HUMAN_APPROVAL_RULE =
  "ordinary bug fixes, copy and typo fixes, and tests that keep behaviour as it is need no human approval.";

/** The defaults as a list, one rule per kind. */
export const DEFAULT_HUMAN_APPROVAL_RULES_TEXT = [
  ...HUMAN_APPROVAL_KINDS.map((kind) => `- ${HUMAN_APPROVAL_KIND_NAMES[kind]} (\`${kind}\`): ${DEFAULT_HUMAN_APPROVAL_RULES[kind]}`),
  "- Otherwise `none`: " + NO_HUMAN_APPROVAL_RULE,
].join("\n");

export type HumanApprovalRules = {
  /** The default rules, always in force. */
  defaults: string;
  /** The organisation's own rules, or null when it adds none. */
  organisation: string | null;
  /** The project's own rules, or null when it adds none. */
  project: string | null;
  /** All three, labelled by source, as agents read them. */
  text: string;
};

/** The effective rules: defaults, then the organisation's, then the project's, each labelled by where it comes from. */
export function effectiveHumanApprovalRules(input: {
  organisation?: string | null;
  project?: string | null;
  organisationName?: string | null;
  projectName?: string | null;
}): HumanApprovalRules {
  const organisation = input.organisation?.trim() || null;
  const project = input.project?.trim() || null;
  const parts = [`Default rules (always in force):\n${DEFAULT_HUMAN_APPROVAL_RULES_TEXT}`];
  if (organisation) parts.push(`Organisation rules${input.organisationName ? ` (${input.organisationName})` : ""}:\n${organisation}`);
  if (project) parts.push(`Project rules${input.projectName ? ` (${input.projectName})` : ""}:\n${project}`);
  return { defaults: DEFAULT_HUMAN_APPROVAL_RULES_TEXT, organisation, project, text: parts.join("\n\n") };
}
