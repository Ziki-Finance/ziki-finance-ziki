"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { PublicContributorForm } from "@/components/public-contributor-form";
import type { FeedbackPortalProject } from "@/lib/public-projects";
export function FeedbackComposeDialog({ product }: { product: FeedbackPortalProject; signedIn?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  // The text box takes focus as the dialog opens.
  useEffect(() => { if (open) body.current?.querySelector("textarea")?.focus(); }, [open]);
  function close() { if (busy) return; setOpen(false); }
  // While the feedback is sending, neither Esc nor a click outside closes it.
  return <><Button onClick={() => setOpen(true)}>Add feedback</Button><Modal isOpen={open} onOpenChange={next => (next ? setOpen(true) : close())} isDismissable={!busy} title="Add feedback" hideTitle className="w-[min(40rem,calc(100vw-1rem))]! max-h-[90dvh]! p-4! sm:p-5!">
    <div ref={body}>
      <div className="mb-4 flex items-center gap-3"><span aria-hidden="true" className="text-base font-semibold">Add feedback</span><span className="border-l border-zk-divider pl-3 text-sm text-zk-muted">{product.name}</span><button type="button" aria-label="Close" disabled={busy} onClick={close} className="ml-auto flex h-8 w-8 items-center justify-center rounded-control text-zk-muted hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-zk-accent">×</button></div>
      <PublicContributorForm compact project={product} orgSlug={product.organisation.slug} projectSlug={product.slug} onCancel={close} onBusyChange={setBusy} />
    </div>
  </Modal></>;
}
