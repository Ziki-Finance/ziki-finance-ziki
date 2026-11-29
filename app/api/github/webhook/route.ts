import { createHash } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { signatureMatches } from "@/lib/github/webhook-signature";
import { GITHUB_EVENTS, trimEventPayload } from "@/lib/github/events";
import { drainJobs, enqueue } from "@/lib/jobs/queue";
import { JOB_HANDLERS } from "@/lib/jobs/handlers";

export const runtime = "nodejs";

/**
 * POST /api/github/webhook (docs/plans/github-pull-request-sync.md, section 4): GitHub tells Ziki the moment a pull
 * request changes, through Ziki's GitHub App (one URL for every installation; secret in GITHUB_WEBHOOK_SECRET).
 *
 * The request only checks the signature and stores the event as a `github.event` job, keyed by GitHub's delivery id
 * so a repeated delivery counts once, then answers 202. Right after answering, it drains that job, so the update lands
 * within seconds; if the server restarts first, the background loop runs it within a minute. Nothing is lost.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "GitHub webhooks are not configured (GITHUB_WEBHOOK_SECRET)." }, { status: 503 });
  const body = await request.text();
  if (!signatureMatches(body, request.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json({ error: "Bad signature." }, { status: 401 });
  }
  const event = request.headers.get("x-github-event") ?? "";
  if (!GITHUB_EVENTS.has(event)) return NextResponse.json({ ok: true, ignored: event === "ping" ? undefined : event });

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Body is not JSON." }, { status: 400 });
  }
  const delivery = request.headers.get("x-github-delivery")?.trim() || createHash("sha256").update(body).digest("hex");
  await enqueue("github.event", delivery, { event, data: trimEventPayload(raw) });
  after(async () => {
    await drainJobs(JOB_HANDLERS, { budgetMs: 25_000, kinds: ["github.event"] });
  });
  return NextResponse.json({ ok: true, queued: delivery }, { status: 202 });
}
