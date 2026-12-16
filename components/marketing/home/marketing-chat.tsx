"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveMarketingSiteAction, sendMarketingRequestAction } from "@/app/(app)/[org]/marketing/actions";
import {
  MARKETING_REQUEST_MAX,
  type MarketingMadeAsset,
  type MarketingMadeTicket,
  type MarketingRequestAnswer,
  type MarketingTurn,
} from "@/lib/marketing/request-split-shared";
import { useChatAttachments } from "@/components/chat-attachments";
import type { ProjectRef } from "@/lib/project-paths";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/** Today's LLM allowance as the Marketing box needs it (#llm-budget): whether a request still fits, and where to subscribe. */
export type MarketingQuota = { low: boolean; plan: "free" | "paid"; upgradeHref: string };

/**
 * The Marketing box (#marketing-request-split), a card of its own above the Marketing list: one chat box, the same as
 * Your App's. A project without a website asks for it in the box: the first message that holds an address saves it
 * (and goes on when it says more). Then each request is split by Ziki's LLM into assets and the tasks that make or
 * improve them, made at once: new assets in the assets list, each task a ticket on its asset. When the organisation's
 * LLM allowance for today is used up, a banner above the box points to the plans.
 */
export function MarketingChat({ slug, siteUrl, quota }: { slug: ProjectRef; siteUrl: string | null; quota: MarketingQuota }) {
  return (
    // The same chat box as Your App's, on its own above the list: the box is the only frame.
    <section aria-labelledby="marketing-agent-title" className="mx-auto mb-4 w-full max-w-[920px]">
      <h2 id="marketing-agent-title" className="sr-only">Marketing requests</h2>
      <PromptStep slug={slug} siteUrl={siteUrl} quota={quota} />
    </section>
  );
}

/**
 * Today's LLM allowance is used up (#llm-budget): what that means here and where to subscribe for more. Shown above the
 * box, and in the conversation when a request is refused.
 */
export function QuotaBanner({ upgradeHref, plan }: { upgradeHref: string; plan: "free" | "paid" }) {
  return (
    <div role="status" data-testid="llm-quota-banner" className="mb-3 flex items-start gap-3 rounded-panel border border-zk-warn-bd bg-zk-warn-bg px-4 py-3 text-zk-warn-fg">
      <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 9v4M12 17h.01" />
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      </svg>
      <div className="min-w-0 flex-1 text-sm">
        <p className="m-0 font-semibold">Today&apos;s AI allowance is used up</p>
        <p className="m-0 mt-0.5">
          {plan === "paid"
            ? "Your organisation has used its AI allowance for today. Requests work again tomorrow (UTC)."
            : "Your organisation has used its free AI allowance for today, so requests can't be turned into assets and tasks until tomorrow (UTC). Subscribe to a plan for a much higher daily allowance."}
        </p>
      </div>
      {plan === "free" ? (
        <Link href={upgradeHref} className={`inline-flex h-9 shrink-0 items-center rounded-control bg-electric-blue-strong px-4 text-sm font-semibold text-white transition hover:opacity-90 ${focus}`}>
          See plans
        </Link>
      ) : null}
    </div>
  );
}

const smallIcon = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, className: "h-4 w-4" } as const;

/** The first web address in a message ("https://acme.com", or a bare "acme.com"), or null. */
function addressIn(text: string): string | null {
  const full = text.match(/https?:\/\/[^\s<>"']+/i)?.[0];
  if (full) return full.replace(/[.,;:!?)]+$/, "");
  const bare = text.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?/i)?.[0];
  return bare ? `https://${bare.replace(/[.,;:!?)]+$/, "")}` : null;
}

/** A turn as the page shows it: a reply also lists what was made from the request, or why nothing was. */
type ChatTurn = MarketingTurn & {
  fileCount?: number;
  assets?: MarketingMadeAsset[];
  tickets?: MarketingMadeTicket[];
  /** The request was refused because today's allowance is used up. */
  quotaHref?: string;
};

/** What the model reads back of a past turn: its text, and what was made from it. */
function historyText(turn: ChatTurn): string {
  const parts = [turn.text];
  if (turn.fileCount) parts.push(`(The person attached ${turn.fileCount} file${turn.fileCount === 1 ? "" : "s"}, such as screenshots.)`);
  if (turn.assets?.length) parts.push(`(Assets used: ${turn.assets.map((asset) => `"${asset.name}"`).join(", ")}.)`);
  if (turn.tickets?.length) parts.push(`(Tickets filed: ${turn.tickets.map((ticket) => `"${ticket.title}"`).join(", ")}.)`);
  return parts.join("\n\n");
}

/** Everyone in the project can send requests, for now. */
function PromptStep({ slug, siteUrl, quota }: { slug: ProjectRef; siteUrl: string | null; quota: MarketingQuota }) {
  const router = useRouter();
  const files = useChatAttachments();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Today's allowance ran out on a request made here, after the page loaded.
  const [quotaRanOut, setQuotaRanOut] = useState(false);
  const [pending, startTransition] = useTransition();
  const videoRequest = useRef<{ text: string; id: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const started = turns.length > 0;
  const outOfQuota = Boolean(siteUrl) && (quota.low || quotaRanOut);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [turns.length, pending]);

  function send(asked?: string) {
    const text = (asked ?? prompt).trim();
    if (!text || pending) return;
    // No website yet: the first message names it. It is saved, then the rest of the message (if any) goes on.
    if (!siteUrl) {
      const address = addressIn(text);
      if (!address) {
        setError("First, paste your website's address, like https://yourproduct.com.");
        return;
      }
      setError(null);
      startTransition(async () => {
        const data = new FormData();
        data.set("siteUrl", address);
        const saved = await saveMarketingSiteAction(slug, undefined, data);
        if (saved.error) {
          setError(saved.error);
          return;
        }
        const rest = text.replace(/https?:\/\/[^\s<>"']+/i, "").replace(address.replace(/^https:\/\//, ""), "").trim();
        setPrompt(rest.length >= 10 ? rest : "");
        router.refresh();
      });
      return;
    }
    if (videoRequest.current?.text !== text) videoRequest.current = { text, id: crypto.randomUUID() };
    const requestId = videoRequest.current.id;
    const sentFiles = files.list;
    const shown: ChatTurn[] = [...turns, { role: "user", text, fileCount: sentFiles.length }];
    setTurns(shown);
    if (!asked) setPrompt("");
    files.clear();
    setError(null);
    startTransition(async () => {
      let answer: MarketingRequestAnswer;
      try {
        answer = await sendMarketingRequestAction(slug, shown.map((turn) => ({ role: turn.role, text: historyText(turn) })), sentFiles, null, requestId);
      } catch {
        answer = { ok: false, error: "The request couldn't be sent. Check your connection and try again." };
      }
      if (answer.ok) {
        videoRequest.current = null;
        setTurns([...shown, { role: "assistant", text: answer.reply || "Done.", assets: answer.assets, tickets: answer.tickets }]);
        // The new assets and tickets show in the lists below.
        if (answer.assets.length || answer.tickets.length) router.refresh();
      } else if (answer.quota) {
        // Out of allowance: the request stays in the conversation, with where to subscribe.
        setQuotaRanOut(true);
        setTurns([...shown, { role: "assistant", text: answer.error, quotaHref: answer.quota.upgradeHref }]);
      } else {
        // Put the message back so it can be sent again.
        setTurns(turns);
        setPrompt(text);
        setError(answer.error);
      }
      inputRef.current?.focus();
    });
  }

  function startOver() {
    videoRequest.current = null;
    setTurns([]);
    setPrompt("");
    setError(null);
    files.clear();
    inputRef.current?.focus();
  }

  return (
    <>
      {outOfQuota ? <QuotaBanner upgradeHref={quota.upgradeHref} plan={quota.plan} /> : null}
      {started ? (
        <div className="mb-4 max-h-[420px] overflow-y-auto px-1">
          <ol aria-label="Conversation" className="flex w-full flex-col gap-4 text-left text-sm">
            {turns.map((turn, index) => (
              <li key={index} className={turn.role === "user" ? "flex justify-end" : "flex flex-col items-start gap-2"}>
                <div
                  className={turn.role === "user"
                    ? "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-zk-tint px-3.5 py-2.5 text-zk-text"
                    : turn.quotaHref
                      ? "max-w-full whitespace-pre-wrap break-words rounded-xl bg-zk-warn-bg px-3.5 py-2.5 leading-relaxed text-zk-warn-fg"
                      : "max-w-full whitespace-pre-wrap break-words leading-relaxed text-zk-text"}
                >
                  <span className="sr-only">{turn.role === "user" ? "You: " : "Ziki: "}</span>
                  {turn.text}
                  {turn.quotaHref ? (
                    <>
                      {" "}
                      <Link href={turn.quotaHref} className={`rounded-sm font-semibold underline ${focus}`}>See plans</Link>
                    </>
                  ) : null}
                </div>
                {turn.assets?.length || turn.tickets?.length ? <MadeWork assets={turn.assets ?? []} tickets={turn.tickets ?? []} /> : null}
              </li>
            ))}
            {pending ? (
              <li className="flex justify-start">
                <p role="status" className="text-zk-muted motion-safe:animate-pulse">Working out the assets and tasks…</p>
              </li>
            ) : null}
          </ol>
          <div ref={endRef} />
        </div>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        className="text-left"
      >
        <label htmlFor={inputId} className="sr-only">{started ? "Reply" : "Your marketing request"}</label>
        <div
          role="presentation"
          // A click anywhere in the box that isn't a control puts the cursor in the text, ready to type.
          onMouseDown={(event) => {
            const target = event.target as HTMLElement;
            if (target.closest("button, a, input, textarea, [role='menu']")) return;
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className="cursor-text rounded-panel border border-zk-border bg-zk-surface px-4 pb-2.5 pt-3 shadow-none focus-within:border-electric-blue-strong/50"
        >
          <textarea
            id={inputId}
            ref={inputRef}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            rows={1}
            maxLength={MARKETING_REQUEST_MAX}
            placeholder={siteUrl
              ? outOfQuota
                ? "Today's AI allowance is used up: requests work again tomorrow."
                : "Say what you want: a page to add or improve, a post to write, a campaign to run…"
              : "Which website should we market? Paste its address, like https://yourproduct.com"}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            className="block max-h-[220px] min-h-[28px] w-full resize-none border-0 bg-transparent p-1 text-[14px] leading-6 text-zk-text placeholder:text-zk-muted focus:outline-none [field-sizing:content]"
          />
          {files.chips}
          {files.error ? <p role="alert" className="m-0 mt-1 px-1 text-xs text-zk-bad-fg">{files.error}</p> : null}
          <div className="mt-2 flex items-center justify-between gap-2">
            <p id={hintId} className="sr-only">Enter to send, Shift+Enter for a new line.</p>
            {files.controls}
            <button type="submit" disabled={pending || !prompt.trim() || outOfQuota} aria-label="Send" title="Send" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zk-text text-zk-surface transition disabled:opacity-30">
              {pending ? <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>}
            </button>
          </div>
        </div>
        {error ? <p id={errorId} role="alert" className="mt-2 px-1 text-sm text-zk-bad-fg">{error}</p> : null}
        {/* Under the box, once there is a conversation: a fresh start. The site is in the header above. */}
        {started ? (
          <p className="m-0 mt-2 flex items-center gap-2 px-2 text-[12px] text-zk-muted">
            <button type="button" onClick={startOver} disabled={pending} className={`shrink-0 rounded-sm font-semibold text-zk-text2 hover:text-zk-text hover:underline disabled:opacity-40 ${focus}`}>
              New chat
            </button>
          </p>
        ) : null}
        {files.dialog}
      </form>
    </>
  );
}

/**
 * What a request made: each asset (new, or the existing one the work is on, in its folder) with its tickets under it.
 * Each opens its page.
 */
export function MadeWork({ assets, tickets }: { assets: MarketingMadeAsset[]; tickets: MarketingMadeTicket[] }) {
  const loose = tickets.filter((ticket) => !assets.some((asset) => asset.name === ticket.assetName));
  return (
    <ul aria-label="What was made" className="flex w-full flex-col gap-2">
      {assets.map((asset) => {
        const own = tickets.filter((ticket) => ticket.assetName === asset.name);
        return (
          <li key={asset.id} className="rounded-xl border border-zk-border bg-zk-surface px-3.5 py-2.5">
            <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-zk-muted">
                {asset.created ? (asset.isFolder ? "New folder" : "New asset") : asset.isFolder ? "Folder" : "Asset"} · {asset.typeName}
                {asset.folderName ? ` · in ${asset.folderName}` : ""}
              </span>
              <Link href={asset.href} className={`rounded-sm font-semibold text-zk-text hover:underline ${focus}`}>{asset.name}</Link>
            </p>
            {own.length ? (
              <ul className="m-0 mt-1.5 flex flex-col gap-1 p-0">
                {own.map((ticket) => <TicketLine key={ticket.number} ticket={ticket} />)}
              </ul>
            ) : null}
          </li>
        );
      })}
      {loose.map((ticket) => <TicketLine key={ticket.number} ticket={ticket} />)}
    </ul>
  );
}

function TicketLine({ ticket }: { ticket: MarketingMadeTicket }) {
  return (
    <li className="flex list-none items-baseline gap-2 text-[13px]">
      <span className="shrink-0 tabular-nums text-zk-muted">#{ticket.number}</span>
      <Link href={ticket.href} className={`min-w-0 truncate rounded-sm text-zk-accent hover:underline ${focus}`}>{ticket.title}</Link>
    </li>
  );
}
