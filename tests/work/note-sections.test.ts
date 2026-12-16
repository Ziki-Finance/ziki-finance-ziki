import { beforeEach, describe, expect, it, vi } from "vitest";

/** Notes sections (#note-sections): agents change only their own entries and comment on others'. */
const db = vi.hoisted(() => ({
  projectNoteEntry: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), groupBy: vi.fn() },
  projectNoteEntryComment: { create: vi.fn() },
  organisationNoteSection: { findMany: vi.fn() },
  projectNoteSection: { findMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agents/audit", () => ({ audit: vi.fn() }));

import {
  addNoteEntry,
  addNoteEntryComment,
  editNoteEntry,
  listNoteSections,
  noteSection,
  noteSectionKey,
  removeNoteEntry,
} from "@/lib/note-sections";
import { isResearchType, withResearchNotesLine } from "@/lib/marketing/research";
import type { NotesActor } from "@/lib/project-notes";

const agentA = { userId: "owner-a", name: "Agent A", organisationId: "o1", projectId: "p1", canEdit: true, agent: { agentId: "agent-a" } } as unknown as NotesActor;
const admin: NotesActor = { userId: "admin", name: "Admin", organisationId: "o1", projectId: "p1", canEdit: true };
const member: NotesActor = { userId: "member", name: "Member", organisationId: "o1", projectId: "p1", canEdit: false };
const entryBy = (agentId: string | null, ownerId: string) => ({ id: "e1", projectId: "p1", section: "website-structure", body: "Pricing pages: /<make>/<model>/<year>/pricing", agentId, ownerId });

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.projectNoteEntry.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "new", ...data }));
  db.projectNoteEntry.update.mockImplementation(async ({ data }: { data: object }) => ({ ...entryBy("agent-a", "owner-a"), ...data }));
  db.projectNoteEntryComment.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "c1", ...data }));
  db.organisationNoteSection.findMany.mockResolvedValue([]);
  db.projectNoteSection.findMany.mockResolvedValue([]);
});

describe("section keys", () => {
  it("turns a name into a key and back", () => {
    expect(noteSectionKey("Website Structure")).toBe("website-structure");
    expect(noteSectionKey("  Competitor  Pricing! ")).toBe("competitor-pricing");
    expect(noteSectionKey("!")).toBeNull();
    expect(noteSection("website-structure").name).toBe("Website Structure");
    expect(noteSection("competitor-pricing").name).toBe("Competitor Pricing");
  });

  it("lists Website Structure first, even while empty", async () => {
    db.projectNoteEntry.groupBy.mockResolvedValue([{ section: "competitor-pricing", _count: { _all: 2 } }]);
    const { sections } = await listNoteSections(agentA);
    expect(sections.map((s) => [s.key, s.entries])).toEqual([
      ["website-structure", 0], ["overview", 0], ["build-and-testing", 0], ["checks-and-gating", 0], ["competitor-pricing", 2],
    ]);
  });
});

describe("who changes an entry", () => {
  it("an agent adds an entry as itself", async () => {
    const { entry } = await addNoteEntry(agentA, "Website Structure", { body: "The site has make, model and year pages." });
    expect(entry).toMatchObject({ section: "website-structure", agentId: "agent-a", ownerId: "owner-a", authorName: "Agent A" });
  });

  it("an agent rewrites and removes its own entry", async () => {
    db.projectNoteEntry.findFirst.mockResolvedValue(entryBy("agent-a", "owner-a"));
    await expect(editNoteEntry(agentA, "e1", { body: "Updated" })).resolves.toMatchObject({ entry: { body: "Updated" } });
    await expect(removeNoteEntry(agentA, "e1")).resolves.toEqual({ id: "e1", removed: true });
  });

  it("an agent can't change or remove another agent's entry, even one of its owner's other agents", async () => {
    db.projectNoteEntry.findFirst.mockResolvedValue(entryBy("agent-b", "owner-a"));
    await expect(editNoteEntry(agentA, "e1", { body: "x" })).rejects.toMatchObject({ status: 403 });
    await expect(removeNoteEntry(agentA, "e1")).rejects.toMatchObject({ status: 403 });
    expect(db.projectNoteEntry.delete).not.toHaveBeenCalled();
  });

  it("but comments on it", async () => {
    db.projectNoteEntry.findFirst.mockResolvedValue({ id: "e1", section: "website-structure" });
    const { comment } = await addNoteEntryComment(agentA, "e1", { body: "The year pages moved to /pricing/<year>." });
    expect(comment).toMatchObject({ entryId: "e1", agentId: "agent-a" });
  });

  it("an owner or admin removes any entry; a member only their own", async () => {
    db.projectNoteEntry.findFirst.mockResolvedValue(entryBy("agent-b", "owner-b"));
    await expect(removeNoteEntry(admin, "e1")).resolves.toMatchObject({ removed: true });
    await expect(removeNoteEntry(member, "e1")).rejects.toMatchObject({ status: 403 });
    db.projectNoteEntry.findFirst.mockResolvedValue(entryBy(null, "member"));
    await expect(removeNoteEntry(member, "e1")).resolves.toMatchObject({ removed: true });
  });
});

describe("Research tasks", () => {
  it("say which section their findings go in", () => {
    expect(isResearchType("Research")).toBe(true);
    expect(isResearchType("SEO")).toBe(false);
    const description = withResearchNotesLine("Find every kind of pricing page on the site.", "p1", "Website Structure");
    expect(description).toContain("section Website Structure");
    expect(description).toContain("/api/v1/projects/p1/notes/sections/website-structure");
    expect(withResearchNotesLine(description, "p1", "Website Structure")).toBe(description);
  });
});
