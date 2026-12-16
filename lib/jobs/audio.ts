import "server-only";
import { after } from "next/server";
import { publish } from "@/lib/agent-api/events";
import { reviewNewTicket } from "@/lib/ticket-review";
import { structureIdea } from "@/lib/idea-structuring";
import { reportSummarySchema } from "@/lib/validations/report-summary";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AUDIO_FILE_EXTENSION } from "@/lib/attachments";
import { askOpenRouter } from "@/lib/ai";
import { linkLlmUsageToTicket, type LlmActor } from "@/lib/llm-budget";
import { findSecrets } from "@/lib/security/secrets";
import { drainJobs, enqueue } from "@/lib/jobs/queue";

const MODEL = "openai/whisper-large-v3-turbo";
/** Whisper is priced by duration, one input unit a second: an organisation is charged an hour at most per recording. */
const MAX_SECONDS = 3600;
const jobSchema = z.object({
  bugId: z.string(),
  commentId: z.string().nullable(),
  fileIds: z.array(z.string()).min(1),
  writeReport: z.boolean(),
  /** When the report or comment was filed: the transcription and what follows are dated from it (#ai). */
  requestedAt: z.iso.datetime(),
});

// Only linked uploads have a known access policy and a billing organisation.
// Never put audio, transcripts, ticket text or credentials in the queue.
const eligibleReport = {
  isDeleted: false, securityFinding: null, OR: [{ typeId: null }, { type: { is: { security: false } } }],
} satisfies Prisma.BugWhereInput;

export async function queueAudio(tx: Prisma.TransactionClient, bugId: string, commentId: string | null, ids: string[], writeReport: boolean, requestedAt: Date) {
  if (!ids.length) return false;
  const files = await tx.attachment.updateManyAndReturn({
    where: {
      id: { in: ids }, bugId, commentId, securityFindingId: null, bug: eligibleReport,
      contentType: { startsWith: "audio/" }, transcriptionStatus: null,
    },
    data: { transcriptionStatus: "pending" },
    select: { id: true },
  });
  if (!files.length) return false;
  const fileIds = [...new Set(ids)].filter(id => files.some(f => f.id === id));
  const key = commentId ? `comment:${commentId}` : `ticket:${bugId}`;
  await enqueue("audio.transcribe", key, { bugId, commentId, fileIds, writeReport, requestedAt: requestedAt.toISOString() }, requestedAt, tx);
  return true;
}

// The only place transcription runs: right after the request that filed the
// recording (#ai: nothing scheduled calls a model). The queue keeps two runs
// from taking the same job.
let draining = false;
export function startAudioAfterResponse() {
  after(async () => {
    if (draining) return;
    draining = true;
    try {
      await drainJobs({ "audio.transcribe": transcribeAudioJob }, { kinds: ["audio.transcribe"], batch: 1, budgetMs: 40_000 });
    } finally {
      draining = false;
    }
  });
}

const responseSchema = z.object({
  text: z.string(),
  usage: z.object({ seconds: z.number().nonnegative(), cost: z.number().nonnegative().optional() }),
});

type Recording = { contentType: string; data: Uint8Array };

type Transcription = { transcriptionStatus: string; transcript?: string };

/**
 * One recording through Whisper, via lib/ai.ts (#ai): charged to `actor`, dated `requestedAt`, made once. Never throws:
 * a failure is the status it ends in.
 */
export async function transcribeRecording(file: Recording, actor: LlmActor, bugId: string, requestedAt: Date): Promise<Transcription> {
  const format = AUDIO_FILE_EXTENSION[file.contentType];
  if (!format) return { transcriptionStatus: "unavailable" };
  const form = new FormData();
  form.set("model", MODEL);
  form.set("file", new Blob([new Uint8Array(file.data)], { type: file.contentType }), `voice.${format}`);
  let unreadable = false;
  const outcome = await askOpenRouter<string>(
    {
      actor, purpose: "audio_transcription", where: "audio.transcribe", requestedAt,
      model: MODEL, worstCase: { inputTokens: MAX_SECONDS, outputTokens: 0 },
    },
    {
      path: "/v1/audio/transcriptions",
      body: { form },
      timeoutMs: 35_000,
      read: (status, body) => {
        unreadable = [400, 413, 415, 422].includes(status);
        const parsed = responseSchema.safeParse(body);
        if (!parsed.success) return { value: null, tokens: { inputTokens: 0, outputTokens: 0 } };
        return {
          value: parsed.data.text,
          tokens: { inputTokens: Math.min(MAX_SECONDS, Math.ceil(parsed.data.usage.seconds)), outputTokens: 0 },
          reportedCostUsd: parsed.data.usage.cost ?? null,
        };
      },
    },
  );
  if (outcome.status === "ok" || outcome.status === "failed") await linkLlmUsageToTicket(prisma, outcome.usageId, bugId);
  if (outcome.status === "budget_exhausted") return { transcriptionStatus: "budget_exhausted" };
  if (outcome.status === "not_configured") return { transcriptionStatus: "unavailable" };
  if (outcome.status !== "ok") return { transcriptionStatus: unreadable ? "unreadable" : "failed" };
  const transcript = outcome.value.trim();
  if (!transcript) return { transcriptionStatus: "silent" };
  if (findSecrets(transcript).length) return { transcriptionStatus: "withheld" };
  return { transcriptionStatus: "ready", transcript };
}

export const VOICE_TITLE = "Voice report";
export const VOICE_DESCRIPTION = "The original report is in the attached recording.";
export const VOICE_SUMMARY = "A voice report was submitted. Listen to the recording for details.";

/** The `audio.transcribe` job. Run only by `startAudioAfterResponse`; a failed transcription is final, never retried. */
export async function transcribeAudioJob(payload: Prisma.JsonValue) {
  const parsed = jobSchema.parse(payload);
  const { bugId, commentId, fileIds, writeReport } = parsed;
  const requestedAt = new Date(parsed.requestedAt);
  const scope = {
    bugId, commentId, securityFindingId: null, bug: eligibleReport,
    ...(commentId ? { comment: { deletedAt: null } } : {}),
  };
  const draft = await prisma.bug.findFirst({
    where: { id: bugId, ...eligibleReport },
    select: { organisationId: true, createdByAgentId: true },
  });
  if (!draft) return;
  const actor = { organisationId: draft.organisationId, agentId: draft.createdByAgentId };
  const transcripts: string[] = [];
  // One recording at a time. A run taken again after a crash skips files already done.
  for (const id of fileIds) {
    const where = { id, ...scope };
    const saved = await prisma.attachment.findFirst({
      where, select: { transcriptionStatus: true, transcript: true, comment: { select: { agentId: true } } },
    });
    if (!saved) continue;
    if (saved.transcriptionStatus !== "pending") {
      if (saved.transcript) transcripts.push(saved.transcript);
      continue;
    }
    const file = await prisma.attachment.findFirst({ where, select: { contentType: true, data: true } });
    if (!file) continue;
    const data = await transcribeRecording(file, commentId ? { ...actor, agentId: saved.comment?.agentId } : actor, bugId, requestedAt)
      .catch((): Transcription => ({ transcriptionStatus: "failed" }));
    const written = await prisma.attachment.updateMany({ where: { ...where, transcriptionStatus: "pending" }, data });
    if (written.count && data.transcript) transcripts.push(data.transcript);
  }
  if (!writeReport || commentId || !actor.agentId || transcripts.length !== fileIds.length) return;
  await writeVoiceReport(bugId, actor, transcripts, requestedAt);
}

async function writeVoiceReport(bugId: string, actor: LlmActor, transcripts: string[], requestedAt: Date) {
  // Don't overwrite work or act on a decision made while the job was waiting.
  const untouched = {
    id: bugId, ...eligibleReport, organisationId: actor.organisationId,
    substatus: "needs_review", jevEvaluatedAt: null, vettedAt: null, reviews: { none: {} },
  } satisfies Prisma.BugWhereInput;
  const original = { ...untouched, revisions: { none: {} } };
  const draft = await prisma.bug.findFirst({
    where: original, select: { title: true, description: true, summary: true, reporterId: true, projectId: true },
  });
  if (!draft) {
    // Resume a crash between committing the write-up and asking Jev.
    const revision = { note: "Written from a voice report.", editedByAgentId: actor.agentId };
    if (await prisma.bug.findFirst({
      where: { ...untouched, revisions: { some: revision, every: revision } }, select: { id: true },
    })) {
      await reviewNewTicket(bugId, actor, requestedAt);
    }
    return;
  }
  const notes = draft.description === VOICE_DESCRIPTION ? "" : draft.description;
  const text = transcripts.join("\n\n");
  const description = [notes, "Spoken report", text].filter(Boolean).join("\n\n");
  const result = await structureIdea({ title: draft.title, description: description.slice(0, 20000), voice: true }, actor, requestedAt);
  const usageId = result.status === "structured" || result.status === "failed" ? result.usageId : null;
  if (usageId) await linkLlmUsageToTicket(prisma, usageId, bugId);
  const structured = result.status === "structured" ? result.idea : null;
  const complete = description.length <= 20000 && (!!structured || description.length <= 5000);
  const excerpt = text.replace(/\s+/g, " ").trim();
  const summary = reportSummarySchema.safeParse(excerpt.slice(0, 300));
  const values = {
    title: structured?.title ?? (draft.title === VOICE_TITLE && excerpt.length >= 3 ? excerpt.slice(0, 100) : draft.title),
    description: structured?.description ?? description.slice(0, 5000),
    summary: draft.summary === VOICE_SUMMARY ? (summary.success ? summary.data : null) : draft.summary,
  };
  if (findSecrets([values.title, values.description, values.summary].join("\n")).length) return;
  const changed = await prisma.$transaction(async tx => {
    const updated = await tx.bug.updateMany({
      where: { ...original, title: draft.title, description: draft.description, summary: draft.summary }, data: values,
    });
    if (!updated.count) return false;
    await tx.bugRevision.create({ data: {
      bugId, title: draft.title, description: draft.description, editedById: draft.reporterId,
      editedByAgentId: actor.agentId, note: complete ? "Written from a voice report." : "Partial voice report. Check the full transcript.",
    } });
    await tx.bugActivity.create({ data: {
      bugId, actorId: draft.reporterId, type: "edited", summary: "Added the voice report to the ticket",
    } });
    await publish(tx, {
      type: "issue.updated", organisationId: actor.organisationId, projectId: draft.projectId,
      actorAgentId: actor.agentId, bugId, payload: { issueId: bugId, changed: Object.keys(values) },
    });
    return true;
  });
  // A partial write-up needs a person to check the full recording.
  if (changed && complete) {
    await reviewNewTicket(bugId, actor, requestedAt);
  }
}
