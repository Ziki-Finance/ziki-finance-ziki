"use client";

import { useState, useTransition } from "react";
import { updateVideoGuidelinesAction } from "@/app/(app)/[org]/marketing/settings/actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { VIDEO_GUIDELINES_MAX } from "@/lib/marketing/video";
import type { ProjectRef } from "@/lib/project-paths";

export function VideoGuidelinesForm({ slug, initial, readOnly = false }: { slug: ProjectRef; initial: string; readOnly?: boolean }) {
  const [guidelines, setGuidelines] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await updateVideoGuidelinesAction(slug, guidelines);
        if (result.error) setMessage({ text: result.error, error: true });
        else {
          setSaved(guidelines);
          setMessage({ text: "Video guidelines saved." });
        }
      } catch {
        setMessage({ text: "Could not save the video guidelines. Try again.", error: true });
      }
    });
  }

  return (
    <section aria-labelledby="video-guidelines-heading" className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
      <h2 id="video-guidelines-heading" className="m-0 text-base font-bold text-zk-text">Video generation guidelines</h2>
      <p className="mt-2 text-sm text-zk-text2">Instructions included on new video tasks for this project, such as brand style, preferred providers, formats and approved budget. Never enter API keys here.</p>
      {readOnly ? <p className="mt-3 whitespace-pre-wrap break-words text-sm text-zk-text">{initial || "No custom guidelines yet."}</p> : (
        <form className="mt-3 flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <Textarea aria-label="Video generation guidelines" value={guidelines} onChange={(event) => setGuidelines(event.target.value)} maxLength={VIDEO_GUIDELINES_MAX} rows={5} disabled={pending} placeholder="Use the brand colours, show real product features, prefer low-cost video generation, and include captions…" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zk-muted">{guidelines.length}/{VIDEO_GUIDELINES_MAX}</span>
            <Button type="submit" disabled={pending || guidelines === saved}>{pending ? "Saving…" : "Save guidelines"}</Button>
          </div>
          {message && <p role={message.error ? "alert" : "status"} className="m-0 text-sm text-zk-text2">{message.text}</p>}
        </form>
      )}
    </section>
  );
}
