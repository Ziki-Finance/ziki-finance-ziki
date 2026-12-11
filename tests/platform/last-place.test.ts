import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({ user: { findUnique: vi.fn(), update: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));

import { lastPlaceFor, rememberPlace } from "@/lib/last-place";
import { recentDockAgent } from "@/lib/agents-dock";

describe("last place (#1680)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ lastOrganisationId: "org-a", lastProjectId: "p-1" });
  });

  it("reads the remembered organisation and project", async () => {
    expect(await lastPlaceFor("u")).toEqual({ organisationId: "org-a", projectId: "p-1" });
  });

  it("writes nothing while the person stays in the same place", async () => {
    await rememberPlace("u", { organisationId: "org-a", projectId: "p-1" });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("writes only what changed, and a null project forgets it", async () => {
    await rememberPlace("u", { organisationId: "org-a", projectId: "p-2" });
    expect(prisma.user.update).toHaveBeenLastCalledWith({ where: { id: "u" }, data: { lastProjectId: "p-2" } });
    await rememberPlace("u", { organisationId: "org-b", projectId: null });
    expect(prisma.user.update).toHaveBeenLastCalledWith({ where: { id: "u" }, data: { lastOrganisationId: "org-b", lastProjectId: null } });
  });

  it("never breaks a page when the database fails", async () => {
    prisma.user.findUnique.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await lastPlaceFor("u")).toEqual({ organisationId: null, projectId: null });
    await expect(rememberPlace("u", { organisationId: "org-a" })).resolves.toBeUndefined();
  });
});

describe("agents dock (#1704)", () => {
  it("leaves out other people's agents that have gone offline", () => {
    expect(recentDockAgent({ status: "offline" })).toBe(false);
    for (const status of ["working", "waiting", "stuck", "idle"]) expect(recentDockAgent({ status })).toBe(true);
  });
});
