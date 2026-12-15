import { DEFAULT_PLAN_SETTINGS } from "@/lib/plans";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { AgentContext } from "@/lib/agents/require-agent";

vi.mock("@/lib/security/secret-guard", async (original) => ({
  ...(await original<typeof import("@/lib/security/secret-guard")>()),
  checkPostForSecrets: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { agentCallBody } from "@/lib/agent-api/call-body";
import { checkCallFiles, storeCallFiles, withFileDigests, type CallFile } from "@/lib/call-files";

/** Files are sent in the call that uses them: named in its text, checked before anything is written, and stored within the organisation's quota. */
const agent = { agentId: "a", name: "Ada", ownerId: "ada", organisationId: "org", level: "working" } as AgentContext;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MB = 1024 * 1024;
const file = (name: string, size = 16, head = PNG) => {
  const bytes = new Uint8Array(size);
  bytes.set(head);
  return new File([bytes], name);
};
const MP4 = [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, ...new TextEncoder().encode("hdlr........vide")];

function call(payload: unknown, files: File[], extra: [string, string][] = []) {
  const form = new FormData();
  form.set("payload", JSON.stringify(payload));
  for (const item of files) form.append("file", item);
  for (const [key, value] of extra) form.append(key, value);
  return agentCallBody(agent, new NextRequest("http://localhost/api/v1/issues/1/comments", { method: "POST", body: form }), "test");
}

describe("files in a call", () => {
  it("puts each named file's address where the text or a field names it, and leaves code alone", async () => {
    const { body, files } = await call({ body: "See ![it](file:after.png), as `![x](file:other.png)`", screenshots: ["file:after.png"] }, [file("after.png")]);
    const address = `/api/attachments/${files[0].id}`;
    expect(body).toEqual({ body: `See ![it](${address}), as \`![x](file:other.png)\``, screenshots: [address] });
  });

  it("takes plain JSON without files, and refuses a name that wasn't sent", async () => {
    const json = (body: unknown) => agentCallBody(agent, new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), "test");
    expect(await json({ body: "Hello." })).toEqual({ body: { body: "Hello." }, files: [] });
    await expect(json({ body: "![it](file:gone.png)" })).rejects.toMatchObject({ status: 422, body: { error: "file_not_sent" } });
  });

  it("refuses two files of one name when it is used, too many files, and an unknown part", async () => {
    await expect(call({ body: "![it](file:a.png)" }, [file("a.png"), file("a.png")])).rejects.toMatchObject({ status: 422, body: { error: "file_name_repeated" } });
    await expect(call({}, Array.from({ length: 6 }, (_, i) => file(`${i}.png`)))).rejects.toMatchObject({ status: 422, body: { error: "too_many_files" } });
    await expect(call({}, [], [["audio", "x"]])).rejects.toMatchObject({ status: 400 });
  });

  it("allows video up to 25 MB, images up to 5 MB, and refuses HTML", async () => {
    const sender = { organisationId: "org", source: "test", actor: { kind: "agent" as const, agentId: "a", agentName: "Ada", ownerId: "ada" } };
    expect(await checkCallFiles([file("clip.mp4", 20 * MB, MP4)], sender)).toMatchObject([{ kind: "video", contentType: "video/mp4" }]);
    await expect(checkCallFiles([file("clip.mp4", 25 * MB + 1, MP4)], sender)).rejects.toMatchObject({ status: 413 });
    await expect(checkCallFiles([file("big.png", 6 * MB)], sender)).rejects.toMatchObject({ status: 413 });
    await expect(checkCallFiles([new File(["<html><script>1</script>"], "a.png")], sender)).rejects.toMatchObject({ status: 415 });
  });

  it("makes the same call sent twice read the same", () => {
    const sent = (id: string): CallFile => ({ id, filename: "a.png", contentType: "image/png", kind: "image", bytes: new Uint8Array(), digest: "same" });
    expect(withFileDigests("/api/attachments/one", [sent("one")])).toBe(withFileDigests("/api/attachments/two", [sent("two")]));
  });

  it("stores files up to the organisation's quota and nothing past it", async () => {
    const create = vi.fn();
    const tx = (used: number) => ({
      $queryRaw: vi.fn(),
      attachment: { create, aggregate: async () => ({ _sum: { size: used } }) },
      organisationSubscription: { findUnique: async () => null },
      membership: { count: async () => 1 },
      planSettings: { findUnique: async () => ({ ...DEFAULT_PLAN_SETTINGS, freeStorageMb: 1 }) },
    }) as never;
    const sent: CallFile = { id: "f1", filename: "a.png", contentType: "image/png", kind: "image", bytes: new Uint8Array(100), digest: "d" };
    const target = { uploaderId: "ada", organisationId: "org", bugId: "bug" };
    await expect(storeCallFiles(tx(MB - 99), [sent], target)).rejects.toMatchObject({ status: 413, body: { error: "storage_quota_exceeded" } });
    expect(create).not.toHaveBeenCalled();
    expect(await storeCallFiles(tx(MB - 100), [sent], target)).toEqual(["f1"]);
  });
});
