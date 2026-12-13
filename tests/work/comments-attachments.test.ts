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

const saveSuggestion = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({
  prisma: {
    ticketPlanVersion: { findFirst: vi.fn(async () => ({ number: 2, designs: [{ id: "screen" }] })) },
    ticketPlanSuggestion: { create: saveSuggestion, findFirst: vi.fn(), updateMany: vi.fn() },
    $transaction: (fn: (tx: object) => unknown) => fn(prisma),
    ticketPlanDesign: { findUniqueOrThrow: vi.fn(async () => ({
      version: { body: "Allow reconnection", plan: { bug: { projectId: "p", organisationId: "o" } } },
      attachment: { filename: "Connect.png", contentType: "image/png", data: Buffer.from("image") },
    })) },
    projectNotes: { findUnique: vi.fn(async () => ({ body: "Remember the last device" })) },
    projectNoteEntry: { findMany: vi.fn(async () => []) },
    bug: { findFirst: vi.fn() },
    issueNumberAlias: { findUnique: vi.fn(async () => null) },
    comment: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
    membership: { findUnique: vi.fn() },
    projectMembership: { findUnique: vi.fn() },
    attachment: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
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

import { replyToDesign, acknowledgeDesign } from "@/lib/design-acknowledgement";
import { addPlanSuggestion } from "@/lib/ticket-plan";
const assistant = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ziki-llm", () => ({ askZikiLlm: assistant }));
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { GET, DELETE } from "@/app/api/attachments/[id]/route";
import { POST as upload } from "@/app/api/uploads/route";
import { checkAttachment } from "@/lib/attachments";
import { transcribeAudioJob } from "@/lib/jobs/audio";
import { MAX_ATTEMPTS } from "@/lib/jobs/queue";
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
  it("serves a Feedback ticket's screenshots by its project's visibility, as once it is approved (#1721)", async () => {
    userMock.mockResolvedValue({ id: "outsider", role: "user" });
    membershipFindUnique.mockResolvedValue(null);
    vi.mocked(prisma.projectMembership.findUnique).mockResolvedValue(null);
    const parent = { isDeleted: false, status: "feedback", organisationId: "org", projectId: "project", typeId: null, reporterId: "reporter", project: { visibility: "public" } };
    const file = { uploaderId: "reporter", filename: "shot.png", contentType: "image/png", size: 3, data: Buffer.from("png"), bug: parent, comment: null };
    findUnique.mockResolvedValue(file);
    expect((await makeRequest("private-shot")).status).toBe(200);
    membershipFindUnique.mockResolvedValue({ userId: "triager" });
    expect((await makeRequest("private-shot")).status).toBe(200);
    membershipFindUnique.mockResolvedValue(null);
    findUnique.mockResolvedValue({ ...file, bug: { ...parent, status: "open" } });
    expect((await makeRequest("approved-shot")).status).toBe(200);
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

vi.mock("@/lib/llm-budget", () => ({
  reserveLlmBudget: async () => ({ ok: true, reservation: { id: "speech" } }),
  settleLlmUsage: vi.fn(), releaseLlmReservation: vi.fn(), linkLlmUsageToTicket: vi.fn(),
}));

describe("background voice notes", () => {
  const job = { bugId: "ticket", commentId: "comment", fileIds: ["voice"], writeReport: false };
  const read = vi.mocked(prisma.attachment.findFirst) as unknown as ReturnType<typeof vi.fn>;
  const write = vi.mocked(prisma.attachment.updateMany) as unknown as ReturnType<typeof vi.fn>;

  async function processNote(response: Response, attempt = 1, status = "pending") {
    const ticket = vi.mocked(prisma.bug.findFirst) as unknown as ReturnType<typeof vi.fn>;
    ticket.mockResolvedValueOnce({ organisationId: "org" });
    write.mockReset().mockResolvedValue({ count: 1 });
    read.mockReset().mockResolvedValueOnce({ transcriptionStatus: status, comment: { agentId: "author" } })
      .mockResolvedValueOnce({ contentType: "audio/webm", data: new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]) });
    const fetchSpeech = vi.fn(async () => response);
    vi.stubEnv("OPEN_ROUTER_KEY", "test-only");
    vi.stubGlobal("fetch", fetchSpeech);
    try {
      await transcribeAudioJob(job, attempt);
      return fetchSpeech.mock.calls.length;
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  }

  it("keeps the transcript with the recording and never pays again for a completed file", async () => {
    await processNote(Response.json({ text: "  Save is broken. ", usage: { seconds: 2 } }));
    expect(write.mock.calls[0][0].data).toEqual({ transcriptionStatus: "ready", transcript: "Save is broken." });
    expect(await processNote(new Response(), 2, "ready")).toBe(0);
    expect(write.mock.calls).toHaveLength(0);
  });

  it("stops before reading audio if the parent is deleted or no longer eligible", async () => {
    const ticket = vi.mocked(prisma.bug.findFirst) as unknown as ReturnType<typeof vi.fn>;
    ticket.mockResolvedValueOnce(null);
    read.mockReset();
    await transcribeAudioJob(job, 1);
    expect(read.mock.calls).toHaveLength(0);
  });

  it("keeps an unreadable recording without retrying a format error", async () => {
    await processNote(new Response("private diagnostics", { status: 415 }));
    expect(write.mock.calls[0][0].data).toEqual({ transcriptionStatus: "unreadable" });
  });

  it("keeps silence distinct from a service failure and never stores provider diagnostics", async () => {
    await processNote(Response.json({ text: " ", usage: { seconds: 1 } }));
    expect(write.mock.calls[0][0].data).toEqual({ transcriptionStatus: "silent" });
    await expect(processNote(new Response("private diagnostics", { status: 503 }))).rejects.toThrow(/^Audio transcription will retry$/);
    expect(write.mock.calls).toHaveLength(0);
    await processNote(new Response("private diagnostics", { status: 503 }), MAX_ATTEMPTS);
    expect(write.mock.calls[0][0].data).toEqual({ transcriptionStatus: "failed" });
  });
});

/** #one-ticket: a ticket in Feedback is a ticket, and its comments are read through the issue route like any other's. */
describe("comments on a ticket in Feedback", () => {
  const scope = { organisationId: "organisation-ziki", projectId: "project-1" };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists them on the issue route, and an unknown number is a plain 404", async () => {
    const { listAgentIssueComments } = await import("@/lib/agent-api/issues");
    const bugFindFirst = vi.mocked(prisma.bug.findFirst) as unknown as ReturnType<typeof vi.fn>;
    bugFindFirst.mockResolvedValue({ id: "ticket-1", number: 12 });
    await expect(listAgentIssueComments(scope, "12", new URLSearchParams())).resolves.toMatchObject({ items: [] });
    expect(prisma.comment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ bugId: "ticket-1" }) }));
    bugFindFirst.mockResolvedValue(null);
    await expect(listAgentIssueComments(scope, "13", new URLSearchParams())).rejects.toMatchObject({ status: 404 });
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

it("saves human marks before AI, keeps one reply on the same revision and ends pending work on failure", async () => {
  const saved: { id: string; body: string; replyPending?: boolean; zikiReplyToId?: string; designId: string }[] = [];
  saveSuggestion.mockImplementation(async ({ data }) => {
    const row = { ...data, id: String(saved.length) };
    saved.push(row);
    return row;
  });
  const pending = (id: string) => saved.find(s => s.id === id && s.replyPending);
  vi.mocked(prisma.ticketPlanSuggestion.findFirst).mockImplementation((async ({ where }: { where: { id: string } }) => pending(where.id) ?? null) as never);
  vi.mocked(prisma.ticketPlanSuggestion.updateMany).mockImplementation((async ({ where }: { where: { id: string } }) => {
    const row = pending(where.id);
    if (row) row.replyPending = false;
    return { count: row ? 1 : 0 };
  }) as never);
  assistant.mockImplementationOnce(async input => ({
    status: "ok", value: { reply: input.messages[0].content.includes("Remember the last device") &&
      input.messages[0].content.includes("Allow reconnection") && input.image ? "Got it. Show the last project first. Is that correct?" : "",
      blocker: "clear", clarification: "Should it have a separate label?" },
  })).mockRejectedValueOnce(new Error("offline"));
  const box = { x1: 0, y1: 0, x2: 0.4, y2: 0.7 };
  const feedback = { planId: "plan", authorId: "member", body: "Put it first",
    design: { attachmentId: "image", version: 2, arrows: [box, { ...box, kind: "rectangle" as const },
      { ...box, kind: "text" as const, text: "Here" },
      { ...box, kind: "freehand" as const, points: [[0,0],[1,1]] as [number, number][] }] } };
  const first = await addPlanSuggestion(feedback);
  expect(saved).toMatchObject([{ body: feedback.body, replyPending: true, arrows: feedback.design.arrows }]);
  await replyToDesign(first);
  await replyToDesign(first);
  expect(saved[1]).toMatchObject({ zikiReplyToId: first, designId: "screen", body: "Got it. Show the last project first." });
  const agent = await addPlanSuggestion({ ...feedback, agentId: "agent" });
  await replyToDesign(agent);
  const last = await addPlanSuggestion({ ...feedback, body: "Move this one" });
  await replyToDesign(last);
  expect(saved).toHaveLength(4);
  expect(saved[3]).toMatchObject({ body: "Move this one", replyPending: false });
  await expect(addPlanSuggestion({ ...feedback, design: { ...feedback.design, version: 1 } })).rejects.toThrow();
  await expect(acknowledgeDesign({ designId: "screen", arrows: [], body: "Remove the banner" })).resolves.not.toContain("?");
  assistant.mockResolvedValueOnce({ status: "ok", value: { reply: "You want one removed.", blocker: "unknown_target",
    clarification: "Which of the two banners? Can you confirm?" } });
  await expect(acknowledgeDesign({ designId: "screen", authorId: "member", arrows: [], body: "Remove it" }))
    .resolves.toBe("You want one removed. Which of the two banners?");
});
