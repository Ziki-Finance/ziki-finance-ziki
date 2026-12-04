/**
 * Titles are plain (#clean-titles): no bracketed descriptors such as "[API]", "[UI/UX]" or "[Bug]" in front, and no
 * area or kind labels such as "Backend:", "Web:" or "Fix:" (#1499). The kind of work is its type, and where it lives is
 * its area or project tag, not its title. This takes any leading tags and labels off, and is how titles are stored and
 * shown.
 */

/** Labels agents put in front of a title, followed by a colon. Only these: a colon after any other word stays. */
const LEADING_LABELS = [
  "backend", "back-end", "frontend", "front-end", "web", "mobile", "ios", "android", "desktop", "api", "ui/ux", "ui", "ux",
  "ops", "devops", "infra", "infrastructure", "docs", "documentation", "db", "database", "server", "client", "cli",
  "bug", "fix", "feature", "feat", "enhancement", "improvement", "chore", "refactor", "design",
];
const LABEL = LEADING_LABELS.map((label) => label.replace(/[/-]/g, (char) => `\\${char}`)).join("|");
const BRACKETED = String.raw`\[[^\]\n]{1,30}\]`;
const LEADING = new RegExp(String.raw`^\s*(?:(?:${BRACKETED}|(?:${LABEL})\s*:)\s*[-:–—]?\s*)+`, "i");

export function cleanTitle(title: string): string {
  const cleaned = title.replace(LEADING, "").trim();
  return cleaned || title.trim();
}
