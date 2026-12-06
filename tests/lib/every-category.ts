import { vi } from "vitest";
import type * as CategoryAccess from "@/lib/category-access";

/**
 * For tests of other rules: everyone sees every type of work, and work is filed with no type (as before types were
 * categories). Who sees which type (#category-access) is proved in tests/security/security-findings.test.ts. Use it as
 * `vi.mock("@/lib/category-access", async (original) => (await import("@/tests/lib/every-category")).everyCategory(original))`.
 */
export async function everyCategory(original: () => Promise<typeof CategoryAccess>): Promise<typeof CategoryAccess> {
  const actual = await original();
  // Read on each call: some tests swap the client the mocked module returns.
  const database = await import("@/lib/prisma");
  return {
    ...actual,
    categoryViewerFor: vi.fn(async () => actual.EVERY_CATEGORY),
    categoryViewerForUserId: vi.fn(async () => actual.EVERY_CATEGORY),
    agentCategoryViewer: vi.fn(async () => actual.EVERY_CATEGORY),
    agentAccess: vi.fn(async () => ({ viewer: actual.EVERY_CATEGORY, db: database.prisma })),
    securityTypeIdFor: vi.fn(async () => null as unknown as string),
    fallbackTypeId: vi.fn(async () => null as unknown as string),
  } as typeof CategoryAccess;
}
