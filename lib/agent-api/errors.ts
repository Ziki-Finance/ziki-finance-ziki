/**
 * The error agent API code throws to answer with a status and a message.
 * It lives on its own so the many modules that only throw it don't load
 * all of `issues.ts` (Prisma, events, notifications) just for this class.
 */
export class IssueApiError extends Error {
  constructor(public status: number, message: string, public body?: Record<string, unknown>) { super(message); }
}

type ZodIssueLike = { path: PropertyKey[]; message: string; code?: string; input?: unknown };

/**
 * The body for a request that failed validation (#1598, #1517): the usual `error` and Zod's `details`, plus `field`
 * (the first problem's path, such as `summary` or `files.0.path`) and a plain `message` naming it, so an agent can
 * fix the request without reading the nested list. Pure: tested on its own.
 */
export function invalidInputBody(issues: readonly ZodIssueLike[]): { error: string; field?: string; message: string; details: readonly ZodIssueLike[] } {
  const first = issues[0];
  const field = first?.path.length ? first.path.map(String).join(".") : undefined;
  const missing = first?.code === "invalid_type" && ("input" in first ? first.input === undefined : /received undefined/i.test(first.message));
  const message = !first
    ? "Invalid input."
    : field
      ? missing ? `${field} is required.` : `${field}: ${first.message}`
      : first.message;
  return { error: "Invalid input.", ...(field ? { field } : {}), message, details: issues };
}
