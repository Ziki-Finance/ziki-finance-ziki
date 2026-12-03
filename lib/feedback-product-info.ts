export const FEEDBACK_PLATFORMS = [
  { slug: "web", name: "Web" },
  { slug: "mobile", name: "Mobile" },
  { slug: "desktop", name: "Desktop" },
] as const;

/** The platform a project is for, read from its address or name (a project called Web, Mobile or Desktop). */
export function feedbackProductPlatforms(product: { slug: string; name: string }): string[] {
  const normalise = (value: string) => value.trim().toLowerCase();
  return FEEDBACK_PLATFORMS.filter(platform => normalise(product.slug) === platform.slug || normalise(product.name) === platform.slug).map(platform => platform.slug);
}

export function feedbackProductSummary(description: string, limit = 170): string {
  const plain = description.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "").replace(/[#*`_>|]/g, "").replace(/\s+/g, " ").trim();
  if (plain.length <= limit) return plain;
  const short = plain.slice(0, limit - 1).replace(/\s+\S*$/, "").trimEnd();
  return `${short}…`;
}

/** The external portal represents the product, never an underlying codebase. */
export function feedbackProductName(project: { name?: string; organisation?: { name: string } | null }): string {
  return project.organisation?.name ?? project.name ?? "";
}

export function feedbackProductCards<T extends { id: string; slug: string; name: string; description: string }>(records: readonly T[], productName: string): T[] {
  const first = records[0];
  return first ? [{ ...first, name: productName, description: `Share your experience and help improve ${productName}.` }] : [];
}
