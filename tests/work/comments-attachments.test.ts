import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/category-access", async (original) => (await import("@/tests/lib/every-category")).everyCategory(original));
vi.mock("@/lib/auth-helpers", () => ({
  requireUser: vi.fn(),
}));

/** Comment permissions and attachment access (#578, #658): files are served only to members of their organisation, unattached uploads only to their uploader; only authors edit comments, and only authors and organisation admins delete them. */
const organisationAccessFor = vi.hoisted(() =>
  vi.fn(async () => ({
    organisationId: "organisation-ziki",
    organisationName: "Ziki",
    organisationSlug: "ziki",
    membershipRole: "member" as "owner" | "admin" | "member",
    admin: false,
  })),
);
vi.mock("@/lib/organisation-access", () => ({ organisationAccessFor }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    bug: { findFirst: vi.fn() },
    idea: { findFirst: vi.fn() },
    comment: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
    membership: { findUnique: vi.fn() },
    projectMembership: { findUnique: vi.fn() },
    attachment: {
      findUnique: vi.fn(),
      delete: vi.fn(),
      create: vi.fn(async ({ data }: { data: { filename: string; contentType: string; size: number } }) => ({ id: "att-new", filename: data.filename, contentType: data.contentType, size: data.size })),
    },
  },
}));
vi.mock("@/lib/session-user", () => ({ resolveSessionUserId: vi.fn(async () => ({ userId: "user-1" })) }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: vi.fn(async () => ({ allowed: true })), RATE_LIMIT_MESSAGE: "Slow down." }));
vi.mock("@/lib/attachment-retention", () => ({ pruneUnlinkedUploads: vi.fn(async () => 0) }));
vi.mock("@/lib/organisation-context", () => ({ currentOrganisationIdFor: vi.fn(async () => "organisation-ziki") }));
vi.mock("@/lib/security/secret-guard", () => ({ checkPostForSecrets: vi.fn(async () => ({ ok: true })) }));

import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { GET, DELETE } from "@/app/api/attachments/[id]/route";
import { POST as upload } from "@/app/api/uploads/route";
import { checkAttachment } from "@/lib/attachments";
import { canDeleteComment, canEditComment } from "@/lib/comment-permissions";
import { markLineCommentAddressed, parsePatch } from "@/lib/line-comments";

const userMock = vi.mocked(requireUser) as unknown as ReturnType<typeof vi.fn>;
const findUnique = vi.mocked(prisma.attachment.findUnique) as unknown as ReturnType<typeof vi.fn>;
const attachmentDelete = vi.mocked(prisma.attachment.delete) as unknown as ReturnType<typeof vi.fn>;
const membershipFindUnique = vi.mocked(prisma.membership.findUnique) as unknown as ReturnType<typeof vi.fn>;

function makeRequest(id: string) {
  return GET(new NextRequest(`http://localhost:3000/api/attachments/${id}`), {
    params: Promise.resolve({ id }),
  });
}

describe("GET /api/attachments/[id]", () => {
  it("keeps idea screenshots private until conversion, then uses issue visibility", async () => {
    userMock.mockResolvedValue({ id: "outsider", role: "user" });
    membershipFindUnique.mockResolvedValue(null);
    vi.mocked(prisma.projectMembership.findUnique).mockResolvedValue(null);
    const parent = { isDeleted: false, organisationId: "org", projectId: "project", project: { visibility: "public" } };
    const file = { uploaderId: "reporter", filename: "shot.png", contentType: "image/png", size: 3, data: Buffer.from("png"), bug: null, idea: parent, comment: null };
    findUnique.mockResolvedValue(file);
    expect((await makeRequest("private-shot")).status).toBe(404);
    membershipFindUnique.mockResolvedValue({ userId: "triager" });
    expect((await makeRequest("private-shot")).status).toBe(200);
    membershipFindUnique.mockResolvedValue(null);
    findUnique.mockResolvedValue({ ...file, bug: parent });
    expect((await makeRequest("converted-shot")).status).toBe(200);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    userMock.mockResolvedValue({ id: "user-1", role: "user" });
  });

  it("returns 404 if attachment is unlinked and uploader is someone else", async () => {
    findUnique.mockResolvedValue({
      uploaderId: "user-2",
      filename: "secret.pdf",
      contentType: "application/pdf",
      size: 100,
      data: Buffer.from("pdf-data"),
      bug: null,
      comment: null,
    });
    const res = await makeRequest("att-1");
    expect(res.status).toBe(404);
  });

  it("returns 200 if attachment is unlinked but uploader is current user", async () => {
    findUnique.mockResolvedValue({
      uploaderId: "user-1",
      filename: "my-draft.log",
      contentType: "text/plain; charset=utf-8",
      size: 10,
      data: Buffer.from("log-content"),
      bug: null,
      comment: null,
    });
    const res = await makeRequest("att-1");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toBe("log-content");
    expect(res.headers.get("Content-Disposition")).toContain('filename="my-draft.log"');
  });

  it("returns 404 if attachment belongs to a deleted issue and user is not admin", async () => {
    userMock.mockResolvedValue({ id: "user-1", role: "user" });
    findUnique.mockResolvedValue({
      uploaderId: "user-1",
      filename: "issue.png",
      contentType: "image/png",
      size: 50,
      data: Buffer.from("png-bytes"),
      bug: { isDeleted: true },
      comment: null,
    });
    const res = await makeRequest("att-2");
    expect(res.status).toBe(404);
  });

  it("returns 404 when a site admin is only a member of the issue's organisation", async () => {
    userMock.mockResolvedValue({ id: "admin-1", role: "admin" });
    findUnique.mockResolvedValue({
      uploaderId: "user-2",
      filename: "issue.png",
      contentType: "image/png",
      size: 50,
      data: Buffer.from("png-bytes"),
      bug: { isDeleted: true, organisationId: "organisation-ziki" },
      comment: null,
    });
    const res = await makeRequest("att-2");
    expect(res.status).toBe(404);
  });

  it("returns 200 for normal user if attachment belongs to an active issue", async () => {
    userMock.mockResolvedValue({ id: "user-3", role: "user" });
    findUnique.mockResolvedValue({
      uploaderId: "user-2",
      filename: "screenshot.webp",
      contentType: "image/webp",
      size: 100,
      data: Buffer.from("webp-bytes"),
      bug: { isDeleted: false, organisationId: "organisation-ziki" },
      comment: null,
    });
    membershipFindUnique.mockResolvedValue({ userId: "user-3" });
    const res = await makeRequest("att-3");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
  });

  it("returns 404 for non-member if attachment belongs to a comment (#578)", async () => {
    userMock.mockResolvedValue({ id: "user-3", role: "user" });
    findUnique.mockResolvedValue({
      uploaderId: "user-2",
      filename: "comment-attachment.png",
      contentType: "image/png",
      size: 100,
      data: Buffer.from("png-bytes"),
      bug: null,
      comment: { bug: { isDeleted: false, organisationId: "organisation-ziki" } },
    });
    membershipFindUnique.mockResolvedValue(null);
    const res = await makeRequest("att-comment");
    expect(res.status).toBe(404);
  });

});

describe("DELETE /api/attachments/[id] (#658)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userMock.mockResolvedValue({ id: "user-1", role: "user" });
  });

  function makeDeleteRequest(id: string) {
    return DELETE(new NextRequest(`http://localhost:3000/api/attachments/${id}`, { method: "DELETE" }), {
      params: Promise.resolve({ id }),
    });
  }

  it("returns 403 when a non-uploader non-admin user tries to delete an attachment", async () => {
    findUnique.mockResolvedValue({
      id: "att-2",
      uploaderId: "other-user",
      bugId: "bug-1",
      commentId: null,
      bug: { organisationId: "organisation-ziki" },
      comment: null,
    });

    const res = await makeDeleteRequest("att-2");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(attachmentDelete).not.toHaveBeenCalled();
  });

});

describe("comment permissions", () => {
  const mine = { authorId: "me" };
  const theirs = { authorId: "them" };

  it("lets only the author edit, and never a deleted comment", () => {
    expect(canEditComment("me", mine)).toBe(true);
    expect(canEditComment("me", theirs)).toBe(false);
    expect(canEditComment("me", { authorId: "me", deletedAt: new Date() })).toBe(false);
  });

  it("lets the author, an organisation admin and the super admin delete, not a site admin who is only a member", () => {
    expect(canDeleteComment("me", "user", mine)).toBe(true);
    expect(canDeleteComment("me", "user", theirs, true)).toBe(true);
    expect(canDeleteComment("me", "super_admin", theirs)).toBe(true);
    expect(canDeleteComment("me", "admin", theirs)).toBe(false);
    expect(canDeleteComment(undefined, "user", theirs)).toBe(false);
  });
});

/** Voice notes and audio files (#audio-attachments): the bytes decide the type, audio gets 10 MB, and players can seek. */
describe("audio attachments", () => {
  const webm = (size: number) => { const bytes = new Uint8Array(size); bytes.set([0x1a, 0x45, 0xdf, 0xa3]); return bytes; };
  const mp3 = Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const m4a = Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
  const heic = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
  const MB = 1024 * 1024;
  beforeEach(() => vi.clearAllMocks());

  function uploadRequest(bytes: Uint8Array<ArrayBuffer>, name: string) {
    const form = new FormData();
    form.set("file", new File([bytes], name, { type: "audio/webm" }));
    return upload(new NextRequest("http://localhost:3000/api/uploads", { method: "POST", body: form }));
  }

  it("accepts recorded and common audio by its bytes, and refuses what only claims to be audio", () => {
    expect(checkAttachment(webm(64), "voice-note.webm")).toMatchObject({ ok: true, kind: "audio", contentType: "audio/webm" });
    expect(checkAttachment(mp3, "song.mp3")).toMatchObject({ ok: true, kind: "audio", contentType: "audio/mpeg" });
    expect(checkAttachment(m4a, "memo.m4a")).toMatchObject({ ok: true, kind: "audio", contentType: "audio/mp4" });
    expect(checkAttachment(heic, "photo.m4a")).toMatchObject({ ok: false, reason: "type" });
    expect(checkAttachment(new TextEncoder().encode("<svg onload=alert(1)>"), "note.mp3")).toMatchObject({ ok: false, reason: "type" });
  });

  it("allows audio up to 10 MB while other files stay at 5 MB", () => {
    expect(checkAttachment(webm(8 * MB), "long.webm")).toMatchObject({ ok: true, kind: "audio" });
    expect(checkAttachment(webm(10 * MB + 1), "too-long.webm")).toMatchObject({ ok: false, reason: "too-large" });
    const png = new Uint8Array(6 * MB);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(checkAttachment(png, "shot.png")).toMatchObject({ ok: false, reason: "too-large" });
  });

  it("stores an uploaded voice note as audio, and refuses one over the limit with 413", async () => {
    const saved = await uploadRequest(webm(2 * MB), "voice-note.webm");
    expect(saved.status).toBe(201);
    expect(await saved.json()).toMatchObject({ contentType: "audio/webm", filename: "voice-note.webm" });

    const refused = await uploadRequest(webm(10 * MB + 1), "too-long.webm");
    expect(refused.status).toBe(413);
    expect(prisma.attachment.create).toHaveBeenCalledTimes(1);
  });

  it("serves audio inline and answers a Range request with just that part", async () => {
    userMock.mockResolvedValue({ id: "user-1", role: "member" });
    const data = Buffer.from(webm(100));
    findUnique.mockResolvedValue({ uploaderId: "user-1", filename: "voice-note.webm", contentType: "audio/webm", size: 100, data, bug: null, comment: null });

    const part = await GET(new NextRequest("http://localhost:3000/api/attachments/att-1", { headers: { range: "bytes=0-3" } }), { params: Promise.resolve({ id: "att-1" }) });
    expect(part.status).toBe(206);
    expect(part.headers.get("Content-Range")).toBe("bytes 0-3/100");
    expect(part.headers.get("Content-Disposition")).toMatch(/^inline/);
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);

    const beyond = await GET(new NextRequest("http://localhost:3000/api/attachments/att-1", { headers: { range: "bytes=500-" } }), { params: Promise.resolve({ id: "att-1" }) });
    expect(beyond.status).toBe(416);
  });
});

/** Comments on ideas (#idea-comments): where they may go, who sees them, and an idea's number on the issue route. */
describe("comments on ideas", () => {
  const scope = { organisationId: "organisation-ziki", projectId: "project-1" };
  const ideaFindFirst = () => vi.mocked(prisma.idea.findFirst) as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refuses stage-entry placements, and takes a reply only under a top-level comment on the same idea", async () => {
    const { placeIdeaComment } = await import("@/lib/idea-comments");
    for (const entry of [{ confirmationId: "c1" }, { deliveryId: "d1" }, { testVerdictId: "t1" }, { mergeReviewId: "m1" }]) {
      await expect(placeIdeaComment(prisma as never, { id: "idea-1" }, entry)).rejects.toMatchObject({ status: 422, code: "not_on_ideas" });
    }
    const commentFindFirst = vi.mocked(prisma.comment.findFirst) as unknown as ReturnType<typeof vi.fn>;
    commentFindFirst.mockResolvedValueOnce(null);
    await expect(placeIdeaComment(prisma as never, { id: "idea-1" }, { parentId: "reply-or-elsewhere" })).rejects.toMatchObject({ status: 422, code: "not_found" });
    expect(commentFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "reply-or-elsewhere", ideaId: "idea-1", deletedAt: null, parentId: null },
    }));
    commentFindFirst.mockResolvedValueOnce({ authorId: "ada" });
    await expect(placeIdeaComment(prisma as never, { id: "idea-1" }, { parentId: "root" })).resolves.toEqual({ parentId: "root", parentAuthorId: "ada" });
    await expect(placeIdeaComment(prisma as never, { id: "idea-1" }, {})).resolves.toEqual({ parentId: null, parentAuthorId: null });
  });

  it("answers 409 is_idea, naming the idea's comments route, when the issue route is given an idea's number", async () => {
    const { listAgentIssueComments } = await import("@/lib/agent-api/issues");
    vi.mocked(prisma.bug.findFirst).mockResolvedValue(null);
    ideaFindFirst().mockResolvedValue({ id: "idea-1", number: 12 });
    await expect(listAgentIssueComments(scope, "12", new URLSearchParams())).rejects.toMatchObject({
      status: 409,
      body: expect.objectContaining({ error: "is_idea", ideaNumber: 12, commentsUrl: "/api/v1/ideas/12/comments" }),
    });
    // Neither an issue nor an idea: still a plain 404.
    ideaFindFirst().mockResolvedValue(null);
    await expect(listAgentIssueComments(scope, "13", new URLSearchParams())).rejects.toMatchObject({ status: 404 });
  });

  it("hides the comments of an idea in a type the reader may not see, as the idea read does (#category-access)", async () => {
    const { listAgentIdeaComments } = await import("@/lib/agent-api/idea-comments");
    ideaFindFirst().mockResolvedValue({ id: "idea-1", number: 12, typeId: "security", reporterId: "someone-else", issue: null });
    const hidden = { all: false as const, hiddenTypeIds: ["security"], reporterId: "owner-1" };
    await expect(listAgentIdeaComments(scope, "12", new URLSearchParams(), hidden)).rejects.toMatchObject({ status: 404 });
    expect(prisma.comment.findMany).not.toHaveBeenCalled();
    // Its reporter still sees it.
    ideaFindFirst().mockResolvedValue({ id: "idea-1", number: 12, typeId: "security", reporterId: "owner-1", issue: null });
    await expect(listAgentIdeaComments(scope, "12", new URLSearchParams(), hidden)).resolves.toMatchObject({ items: [], nextCursor: null });
    expect(prisma.comment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ ideaId: "idea-1", deletedAt: null }) }));
  });
});

describe("feedback on lines of a pull request (#694)", () => {
  it("numbers each changed line in the new version, so a comment lands on the right one", () => {
    const lines = parsePatch(["@@ -10,3 +10,4 @@ save()", " const a = 1;", "-const b = 2;", "+const b = 3;", "+const c = 4;", " end();"].join(String.fromCharCode(10)));
    expect(lines.filter((line) => line.kind !== "hunk").map((line) => [line.kind, line.newLine])).toEqual([
      ["context", 10], ["del", null], ["add", 11], ["add", 12], ["context", 13],
    ]);
  });

  it("lets only the agent working on the issue mark feedback addressed, with a real commit", async () => {
    const db = {
      issueClaim: { findFirst: vi.fn().mockResolvedValueOnce(null) },
      lineComment: { findFirst: vi.fn(), update: vi.fn(), findUniqueOrThrow: vi.fn() },
    };
    await expect(markLineCommentAddressed(db as never, { bugId: "b1", commentId: "c1", agentId: "a1", commitSha: "not-a-sha" })).rejects.toMatchObject({ status: 422, code: "invalid_commit" });
    await expect(markLineCommentAddressed(db as never, { bugId: "b1", commentId: "c1", agentId: "a2", commitSha: "abc1234" })).rejects.toMatchObject({ status: 403, code: "not_holder" });
    expect(db.lineComment.update).not.toHaveBeenCalled();
  });
});
