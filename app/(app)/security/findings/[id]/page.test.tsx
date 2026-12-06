import { describe, expect, it, vi } from "vitest";
import FindingPage from "./page";

const { findFirst } = vi.hoisted(() => ({ findFirst: vi.fn() }));
// A member the Security type is turned off for (#category-access).
vi.mock("@/lib/category-access", async (original) => ({
  ...(await original<typeof import("@/lib/category-access")>()),
  categoryViewerFor: async () => ({ all: false, hiddenTypeIds: ["type-security"], reporterId: "viewer" }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { securityFinding: { findFirst }, issueType: { findMany: async () => [{ id: "type-security" }] } } }));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: async () => ({ id: "viewer", role: "member" }) }));
vi.mock("@/lib/organisation-access", () => ({
  currentOrganisationAccess: async () => ({ organisationId: "org", admin: false }),
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("Not found"); } }));

const props = { params: Promise.resolve({ id: "finding" }), searchParams: Promise.resolve({}) };

describe("finding details access", () => {
  it("rejects a direct link to someone else's finding for a member not allowed security work", async () => {
    findFirst.mockResolvedValueOnce({ organisationId: "org", reporterId: "another", disclosedAt: null });
    await expect(FindingPage(props)).rejects.toThrow("Not found");
  });

  it("lets the reporter open their own finding all the same", async () => {
    findFirst.mockResolvedValueOnce({
      organisationId: "org", reporterId: "viewer", disclosedAt: null,
      title: "Finding", severity: "high", createdAt: new Date(),
      reporter: { name: "Reporter" }, project: { name: "Web", slug: "web", organisation: { slug: "org" } },
      idea: { number: 1, status: "open", isDeleted: false }, bug: null, attachments: [], verifications: [],
    });
    await expect(FindingPage(props)).resolves.toBeDefined();
  });
});
