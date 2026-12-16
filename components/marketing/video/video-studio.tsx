"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { requestVideoAction } from "@/app/(app)/[org]/marketing/actions";
import { useChatAttachments } from "@/components/chat-attachments";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { marketingPath, type ProjectRef } from "@/lib/project-paths";
import { VIDEO_DURATIONS, VIDEO_PROMPT_MAX, VIDEO_RATIOS, type VideoOutput } from "@/lib/marketing/video";

const ratios = VIDEO_RATIOS.map((value) => ({ value, label: value }));
const durations = VIDEO_DURATIONS.map((value) => ({ value: String(value), label: `${value} seconds` }));
type Task = { title: string; href: string; status: string; awaiting?: boolean };

function Player({ output }: { output: VideoOutput }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {/* Delivered files may already contain burned-in captions; no separate caption track is supplied by the delivery. */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video controls playsInline preload="none" src={output.url} onError={() => setFailed(true)} className="max-h-[420px] w-full rounded-control bg-zk-ink" aria-label={`Play ${output.name}`} />
      {failed && <p role="alert" className="m-0 text-sm text-zk-text2">This file could not be played. Open the video file or visit its task to request a replacement.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="min-w-0 break-words font-medium text-zk-text">{output.name}</span>
        <Badge className="bg-zk-chip text-zk-text">{output.status}</Badge>
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        <a className="text-zk-accent hover:underline" href={output.url} target="_blank" rel="noopener noreferrer">Open video file</a>
        {output.taskHref && <Link className="text-zk-accent hover:underline" href={output.taskHref}>View delivery task</Link>}
      </div>
    </div>
  );
}

/** The studio files real marketing work, and previews videos from actual deliveries. */
export function VideoStudio({ slug, assetId, assetName, latestTask, outputs }: { slug: ProjectRef; assetId: string; assetName: string; latestTask: Task | null; outputs: VideoOutput[] }) {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [ratio, setRatio] = useState<string>("9:16");
  const [seconds, setSeconds] = useState("15");
  const [result, setResult] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const request = useRef<{ id: string; signature: string } | null>(null);
  const files = useChatAttachments({ disabled: pending });
  const selected = outputs.find((output) => output.key === selectedKey) ?? outputs[0];
  const task = latestTask?.href === result?.href ? latestTask : result ?? latestTask;

  function submit() {
    const brief = prompt.trim();
    if (pending || brief.length < 10) return;
    const signature = JSON.stringify([brief, ratio, seconds, files.list.map((file) => [file.name, file.size, file.lastModified])]);
    if (request.current?.signature !== signature) request.current = { id: crypto.randomUUID(), signature };
    const requestId = request.current.id;
    setError(null);
    startTransition(async () => {
      try {
        const answer = await requestVideoAction(slug, assetId, { prompt: brief, ratio, seconds: Number(seconds), requestId }, files.list);
        if (!answer.ok) { setError(answer.error); return; }
        const ticket = answer.tickets[0];
        if (!ticket) { setError("No video task was created. Try again."); return; }
        setResult({ title: ticket.title, href: ticket.href, status: "Task filed" });
        setPrompt("");
        files.clear();
        request.current = null;
        router.refresh();
      } catch {
        setError("The video request could not be sent. Try again; the same request will not file a duplicate task.");
      }
    });
  }

  return (
    <section aria-labelledby="video-studio-title" className="rounded-panel border border-zk-border bg-zk-surface p-4 sm:p-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="video-studio-title" className="m-0 text-lg font-bold text-zk-text">Video studio</h2>
        <Link href={marketingPath(slug, "settings") + "#video-guidelines-heading"} className="text-sm text-zk-accent hover:underline">Video guidelines</Link>
      </header>
      <div className="grid gap-5 md:grid-cols-2">
        <form className="flex min-w-0 flex-col gap-3" onSubmit={(event) => { event.preventDefault(); submit(); }} onPaste={files.paste}>
          <label htmlFor={`video-prompt-${assetId}`} className="text-sm font-semibold text-zk-text">Describe the video</label>
          <Textarea id={`video-prompt-${assetId}`} value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={VIDEO_PROMPT_MAX} rows={6} placeholder={`Describe the scenes, message, product and audience for ${assetName}…`} disabled={pending} required />
          {files.chips}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-zk-muted">{files.controls}<span>Reference files</span></div>
            <span className="text-xs text-zk-muted">{prompt.length}/{VIDEO_PROMPT_MAX}</span>
          </div>
          {files.error && <p role="alert" className="m-0 text-sm text-zk-text2">{files.error}</p>}
          <div className="grid grid-cols-2 gap-3">
            <Select label="Aspect ratio" options={ratios} value={ratio} onChange={setRatio} disabled={pending} />
            <Select label="Length" options={durations} value={seconds} onChange={setSeconds} disabled={pending} />
          </div>
          <p className="m-0 text-xs leading-relaxed text-zk-muted">An agent takes the task, chooses a video provider within the approved budget, and delivers the finished video here. The provider cost depends on the model and output.</p>
          <Button type="submit" disabled={pending || prompt.trim().length < 10}>{pending ? "Filing video task…" : "Request video generation"}</Button>
          {error && <p role="alert" className="m-0 text-sm text-zk-text2">{error}</p>}
          {result && <p role="status" className="m-0 text-sm text-zk-text2">Video work filed. <Link href={result.href} className="text-zk-accent hover:underline">Open task</Link></p>}
        </form>
        <div className="flex min-w-0 flex-col gap-3" aria-label="Video results">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold text-zk-text">Generated video</h3>
            <Button type="button" variant="ghost" onClick={() => router.refresh()}>Refresh status</Button>
          </div>
          {selected ? <Player key={selected.key} output={selected} /> : (
            <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-panel border border-zk-border bg-zk-bg p-5 text-center">
              <p className="m-0 text-sm font-medium text-zk-text">{task && task.awaiting !== false ? "Waiting for a video delivery" : "No generated video yet"}</p>
              <p className="m-0 text-sm text-zk-muted">{task ? task.awaiting === false ? "No playable video was delivered. Open the task to review the result." : "The finished video will appear here when the agent delivers it." : "Request generation to get started."}</p>
            </div>
          )}
          {outputs.length > 1 && <Select label="Available videos" options={outputs.map((output) => ({ value: output.key, label: output.name }))} value={selected?.key} onChange={setSelectedKey} />}
          {task && <div className="flex flex-wrap items-center gap-2 rounded-control border border-zk-border p-3 text-sm"><Link href={task.href} className="min-w-0 flex-1 break-words text-zk-accent hover:underline">{task.title}</Link><Badge className="bg-zk-chip text-zk-text">{task.status}</Badge></div>}
        </div>
      </div>
      {files.dialog}
    </section>
  );
}
