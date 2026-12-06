import type { SecuritySeverity } from "@prisma/client";
import { IssueApiError } from "@/lib/agent-api/errors";

/**
 * #category-access on the agent lists: `?security=true` lists only security work, `?security=false` none of it, and
 * `?typeId=` one type. Security work is work in a type marked security (the organisation's Security type). These narrow
 * what the agent may see; they never widen it (that is the agent's scoped client, `agentAccess`).
 */
export function workTypeFilter(params: URLSearchParams): { AND: object[] } | null {
  const security = params.get("security");
  if (security !== null && security !== "true" && security !== "false") {
    throw new IssueApiError(400, "security must be true or false.", { error: "invalid_request", field: "security" });
  }
  const typeId = params.get("typeId")?.trim();
  const conditions: object[] = [];
  if (typeId) conditions.push({ typeId });
  if (security === "true") conditions.push({ type: { is: { security: true } } });
  if (security === "false") conditions.push({ OR: [{ typeId: null }, { type: { is: { security: false } } }] });
  return conditions.length ? { AND: conditions } : null;
}

/** What a list or detail read selects to say whether a piece of work is security work. */
export const securitySelect = {
  type: { select: { name: true, security: true } },
  securityFinding: { select: { severity: true } },
} as const;

/**
 * The `security` block on an idea or issue, in lists and detail alike: null for ordinary work, `{ severity }` for
 * security work (its finding's severity, or null when it was typed Security by hand). The work's `typeName` goes with it.
 */
export function withSecurity<T extends { type?: { name: string; security: boolean } | null; securityFinding?: { severity: SecuritySeverity } | null }>(
  row: T,
): Omit<T, "type" | "securityFinding"> & { typeName: string | null; security: { severity: SecuritySeverity | null } | null } {
  const { type, securityFinding, ...rest } = row;
  const security = type?.security || securityFinding ? { severity: securityFinding?.severity ?? null } : null;
  return { ...rest, typeName: type?.name ?? null, security };
}
