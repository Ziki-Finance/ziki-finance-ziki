"use client";

import Link from "next/link";
import { useId, useRef, useState, useTransition } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { sendMarketingRequestAction } from "@/app/(app)/[org]/marketing/actions";
import { useChatAttachments } from "@/components/chat-attachments";
import { MARKETING_REQUEST_MAX, type MarketingMadeAsset, type MarketingMadeTicket, type MarketingTurn } from "@/lib/marketing/request-split-shared";
import type { ProjectRef } from "@/lib/project-paths";
import { MadeWork, QuotaBanner, type MarketingQuota } from "./marketing-chat";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

type Answer = { text: string; assets: MarketingMadeAsset[]; tickets: MarketingMadeTicket[]; quotaHref?: string };

/**
 * The box on an asset's page (#marketing-request-split): what is typed goes through the same split as the Marketing
 * box, kept to this asset. Ziki's LLM writes the task (or tasks) and files each as a ticket on it; on a folder it can
 * also add sub-assets ("add the Porsche 911"), each with its task. Ziki's answer shows under the box, the list
 * refreshes, and a question it asks can be answered in the box. Charged to the organisation's daily allowance: when it
 * is used up, a banner above the box points to the plans.
 */
export function AssetChat({ slug, assetId, assetName, isFolder, quota }: { slug: ProjectRef; assetId: string; assetName: string; isFolder: boolean; quota: MarketingQuota }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<MarketingTurn[]>([]);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quotaRanOut, setQuotaRanOut] = useState(false);
  const [pending, startTransition] = useTransition();
  const videoRequest = useRef<{ text: string; id: string } | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const boxId = useId();
  const files = useChatAttachments({ disabled: pending });
  const outOfQuota = quota.low || quotaRanOut;

  function send() {
    const body = text.trim();
    if (!body || pending || outOfQuota) return;
    setError(null);
    // The conversation so far, so an answer to Ziki's question is read with the question.
    const history: MarketingTurn[] = [...turns, { role: "user", text: body }];
    if (videoRequest.current?.text !== body) videoRequest.current = { text: body, id: crypto.randomUUID() };
    const requestId = videoRequest.current.id;
    const sentFiles = files.list;
    startTransition(async () => {
      try {
        const result = await sendMarketingRequestAction(slug, history, sentFiles, assetId, requestId);
        if (result.ok) {
          videoRequest.current = null;
          setText("");
          files.clear();
          const made = result.tickets.length > 0;
          // Work was made: the next message starts afresh. A question: keep the thread for the answer.
          setTurns(made ? [] : [...history, { role: "assistant", text: result.reply }]);
          setAnswer({ text: result.reply || "Done.", assets: result.assets.filter((asset) => asset.created), tickets: result.tickets });
          if (made) router.refresh();
        } else if (result.quota) {
          setQuotaRanOut(true);
          setAnswer({ text: result.error, assets: [], tickets: [], quotaHref: result.quota.upgradeHref });
        } else {
          setError(result.error);
        }
      } catch (thrown) {
        unstable_rethrow(thrown);
        setError("Could not send that. Try again.");
      }
    });
  }

  const placeholder = outOfQuota
    ? "Today's AI allowance is used up. Requests work again tomorrow."
    : isFolder
      ? `Say what to do in ${assetName}: a page to add, work on the whole set…`
      : `Say what to do on ${assetName}: a change to make, something to add…`;

  return (
    <div>
      {outOfQuota && !answer?.quotaHref ? <QuotaBanner upgradeHref={quota.upgradeHref} plan={quota.plan} /> : null}
      <div className="rounded-panel border border-zk-border bg-zk-surface px-4 pb-2.5 pt-3 shadow-none focus-within:border-electric-blue-strong/50">
        <label htmlFor={boxId} className="sr-only">Ask for work on {assetName}</label>
        <textarea
          id={boxId}
          ref={boxRef}
          rows={1}
          value={text}
          disabled={pending || outOfQuota}
          maxLength={MARKETING_REQUEST_MAX}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
          className="block max-h-[220px] min-h-[28px] w-full resize-none border-0 bg-transparent p-1 text-[15px] leading-6 text-zk-text placeholder:text-zk-muted focus:outline-none [field-sizing:content]"
        />
        {files.chips}
        {error ?? files.error ? <p role="alert" className="m-0 mt-1 px-1 text-xs text-zk-bad-fg">{error ?? files.error}</p> : null}
        <div className="mt-2 flex items-center justify-between gap-2">
          {files.controls}
          <button
            type="button"
            onClick={send}
            disabled={pending || !text.trim() || outOfQuota}
            aria-label="Send"
            title="Send"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zk-text text-zk-surface transition disabled:opacity-30"
          >
            {pending ? (
              <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            )}
          </button>
        </div>
        {files.dialog}
      </div>
      {answer ? (
        <div role="status" className="mt-2 flex flex-col gap-2 px-1">
          <p className={`m-0 text-[13.5px] ${answer.quotaHref ? "text-zk-warn-fg" : "text-zk-text2"}`}>
            {answer.text}
            {answer.quotaHref && quota.plan === "free" ? (
              <> <Link href={answer.quotaHref} className={`font-semibold text-zk-accent hover:underline ${focus}`}>See plans</Link></>
            ) : null}
          </p>
          {/* New sub-assets get a card; tickets on this asset itself show in the list below. */}
          {answer.assets.length ? <MadeWork assets={answer.assets} tickets={answer.tickets.filter((ticket) => answer.assets.some((asset) => asset.name === ticket.assetName))} /> : null}
        </div>
      ) : null}
    </div>
  );
}
