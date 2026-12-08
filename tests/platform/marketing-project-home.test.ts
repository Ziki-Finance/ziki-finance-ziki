import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { isMarketingProject, projectHomePath } from "@/lib/marketing/project-home";
import { projectRef } from "@/lib/project-paths";

type Where = { where: { track: string | { in: string[] } } };

/** A fake db whose project has tickets on the given tracks (#one-ticket: those in Feedback are tickets too). */
function dbWith(tracks: string[]) {
  // Product work is asked for as product or security (#security-track).
  const findFirst = vi.fn(async ({ where }: Where) =>
    (typeof where.track === "string" ? tracks.includes(where.track) : tracks.some((track) => (where.track as { in: string[] }).in.includes(track))) ? { id: "row" } : null);
  return { bug: { findFirst } } as never;
}

/** Where a project opens (#marketing-home): an all-marketing project opens on its Marketing tab. */
describe("project home (#marketing-home)", () => {
  const ref = projectRef("ziki", "ziki-marketing");

  it("opens an all-marketing project on its organisation's Marketing (#org-marketing)", async () => {
    expect(await isMarketingProject(dbWith(["marketing"]), "p")).toBe(true);
    expect(await projectHomePath(dbWith(["marketing"]), "p", ref)).toBe("/ziki/marketing");
  });

  it("keeps product projects, mixed ones and empty ones on Feedback", async () => {
    for (const tracks of [["product"], ["product", "marketing"], []]) {
      expect(await isMarketingProject(dbWith(tracks), "p")).toBe(false);
      expect(await projectHomePath(dbWith(tracks), "p", ref)).toBe("/ziki/ziki-marketing/new");
    }
  });
});
