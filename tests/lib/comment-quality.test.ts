import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/jobs/queue", () => ({ enqueue: vi.fn() }));

import { citedPaths, commentBodyHash, normaliseCommentBody, pathsNotIn } from "@/lib/comment-quality";

describe("comment quality (#1670)", () => {
  it("compares bodies trimmed, with whitespace collapsed and any case", () => {
    expect(normaliseCommentBody("  Root cause:\n\n  the  Lock  ")).toBe("root cause: the lock");
    expect(commentBodyHash("Same text")).toBe(commentBodyHash("  same\ttext \n"));
    expect(commentBodyHash("Same text")).not.toBe(commentBodyHash("Other text"));
  });

  it("finds the file paths a comment cites, not web addresses", () => {
    const text = "See `lib/agent-api/issues.ts:583` and app/(app)/[org]/page.tsx, not https://example.com/docs/page.html or README.md.";
    expect(citedPaths(text)).toEqual(["lib/agent-api/issues.ts", "app/(app)/[org]/page.tsx"]);
  });

  it("marks only the paths the file list doesn't have, allowing a subfolder prefix", () => {
    const list = ["web/lib/agent-api/issues.ts", "web/app/page.tsx"];
    expect(pathsNotIn(["lib/agent-api/issues.ts", "web/app/page.tsx", "lib/missing.ts"], list)).toEqual(["lib/missing.ts"]);
  });
});
