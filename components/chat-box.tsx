"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { Avatar } from "@/components/avatar";
import { ZikiMark } from "@/components/ziki-mark";
import { Typed } from "@/components/typed-text";
import type { useChatAttachments } from "@/components/chat-attachments";

/**
 * Ziki's one chat widget (#chat-box): the conversation on a sheet of paper rising out of the box, Ziki on the left and
 * you on the right, and the composer under it (Enter sends, Shift+Enter is a new line, + attaches files). The project
 * chat (components/idea-chat.tsx) and a ticket's chat (components/ticket-plan.tsx) both use it, so a fix here is a fix
 * in both. It holds no conversation of its own: the caller keeps the turns and the text.
 */

export type ChatTurn = {
  key?: string | number;
  text: string;
  /** Yours (on the right) or someone else's (on the left). */
  mine: boolean;
  /** Who said it, for their picture and, on the left, their name; leave out for Ziki. */
  who?: { name: string | null; image?: string | null; agent?: boolean } | null;
  /** Small ✓ lines under the bubble: what the message did. */
  activity?: string[];
  /** Images sent with it, shown in the bubble. */
  images?: string[];
};

export function ChatBox({
  turns,
  typeNewest = false,
  onClose,
  text,
  onTextChange,
  onSend,
  pending = false,
  error,
  placeholder,
  inputLabel = "Message",
  ariaLabel = "Chat",
  sendLabel = "Send",
  conversationLabel = "Conversation with Ziki",
  maxLength = 5000,
  files,
  boxRef,
  panelRef,
  className = "",
  header,
  title,
}: {
  /** A title line over the chat; the conversation's × sits at its right end. */
  title?: string;
  turns: ChatTurn[];
  /** Type Ziki's newest reply out, as it arrives (not on a page load). */
  typeNewest?: boolean;
  /** Shows × on the conversation, which runs this. */
  onClose?: () => void;
  text: string;
  onTextChange: (text: string) => void;
  onSend: () => void;
  pending?: boolean;
  error?: string | null;
  placeholder?: string;
  inputLabel?: string;
  ariaLabel?: string;
  sendLabel?: string;
  conversationLabel?: string;
  maxLength?: number;
  files?: ReturnType<typeof useChatAttachments>;
  boxRef?: RefObject<HTMLTextAreaElement | null>;
  panelRef?: RefObject<HTMLDivElement | null>;
  className?: string;
  /** Above the conversation, inside the box's group (a title, a button). */
  header?: ReactNode;
}) {
  const boxId = useId();
  const ownBox = useRef<HTMLTextAreaElement>(null);
  const box = boxRef ?? ownBox;
  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  // Keep the newest message in view as it arrives and types itself out.
  useEffect(() => {
    const list = listRef.current;
    const scroller = scrollRef.current;
    if (!list || !scroller) return;
    const toBottom = () => { scroller.scrollTop = scroller.scrollHeight; };
    toBottom();
    const observer = new ResizeObserver(toBottom);
    observer.observe(list);
    return () => observer.disconnect();
  }, [turns.length, pending]);

  // Grow with the text, up to a few lines.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text, box]);

  const uploading = files?.uploading ?? false;
  const shownError = error ?? files?.error ?? null;

  const shown = turns.length > 0 || pending;
  const closeButton = onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the chat"
          title="Close"
          className={`${title ? "" : "absolute right-2 top-2 z-10 "}inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-zk-muted transition hover:bg-zk-chip hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
  ) : null;

  const conversation = shown ? (
    <div
      className="zk-paper relative mx-auto mb-4 w-[calc(100%-1rem)] max-w-[820px] rounded-panel bg-zk-surface pb-3 shadow-none"
      style={{ animation: "zk-sheet 0.45s ease-out both" }}
    >
      <style>{`
/* The clips end past the edges, so they never cut off the drop shadows. */
@keyframes zk-sheet { from { clip-path: inset(100% -80px -80px -80px); transform: translateY(14px) } to { clip-path: inset(-80px -80px -80px -80px); transform: translateY(0) } }
@keyframes zk-paper { from { clip-path: inset(-40px -40px 100% -40px); transform: translateY(-6px) } to { clip-path: inset(-40px -40px -40px -40px); transform: translateY(0) } }
@keyframes zk-caret { 50% { opacity: 0 } }
@keyframes zk-typing { 0%, 60%, 100% { opacity: 0.3; transform: translateY(0) } 30% { opacity: 1; transform: translateY(-2px) } }
@media (prefers-reduced-motion: reduce) { .zk-paper { animation: none !important } }
`}</style>
      {onClose && !title ? closeButton : null}
      <div ref={scrollRef} className="max-h-[300px] overflow-y-auto px-5 pb-4 pt-4">
        <ol ref={listRef} aria-label={conversationLabel} aria-live="polite" className={`m-0 flex list-none flex-col gap-2.5 p-0 ${title ? "" : "pr-6"}`}>
          {turns.map((turn, index) => {
            const { mine, who } = turn;
            const ziki = !mine && !who;
            const newest = index === turns.length - 1;
            const typing = ziki && newest && typeNewest;
            return (
              <li key={turn.key ?? index} className={`flex items-end gap-2 ${mine ? "flex-row-reverse" : ""}`}>
                {ziki ? (
                  <span aria-hidden="true" className="mb-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zk-text text-zk-surface shadow-none">
                    <ZikiMark className="h-3 w-auto" />
                  </span>
                ) : (
                  <Avatar name={who?.name ?? "You"} image={who?.image ?? null} size="sm" className="mb-0.5 !h-6 !w-6 shadow-none" />
                )}
                <div
                  className={`zk-paper relative max-w-[75%] px-3 py-1.5 text-[13px] leading-relaxed shadow-none ${mine
                    ? "rounded-2xl rounded-br-[4px] bg-zk-text text-zk-surface"
                    : "rounded-2xl rounded-bl-[4px] bg-zk-chip text-zk-text"}`}
                  style={typing ? { animation: "zk-paper 0.5s ease-out both" } : undefined}
                >
                  {/* The little tail on the bubble's bottom corner, toward who said it. */}
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-0 h-3 w-3 ${mine ? "-right-1.5 bg-zk-text [clip-path:polygon(0_0,0_100%,100%_100%)]" : "-left-1.5 bg-zk-chip [clip-path:polygon(100%_0,0_100%,100%_100%)]"}`}
                  />
                  <span className="sr-only">{mine ? "You: " : `${who?.name ?? "Ziki"}: `}</span>
                  {!mine && who ? (
                    <span aria-hidden="true" className="block text-[11px] font-semibold text-zk-muted">{who.name ?? "Someone"}{who.agent ? " · agent" : ""}</span>
                  ) : null}
                  {turn.images?.length ? (
                    <span className="mb-1.5 mt-0.5 flex flex-wrap gap-1.5">
                      {turn.images.map((src) => (
                        // eslint-disable-next-line @next/next/no-img-element -- the image as it was pasted
                        <img key={src} src={src} alt="" className="max-h-40 max-w-[220px] rounded-lg object-cover" />
                      ))}
                    </span>
                  ) : null}
                  {typing ? <Typed text={turn.text} /> : <span className="whitespace-pre-wrap">{turn.text}</span>}
                  {turn.activity?.length ? (
                    <ul className="m-0 mt-1.5 list-none p-0 text-[11.5px] text-zk-muted">
                      {turn.activity.map((line) => <li key={line}>✓ {line}</li>)}
                    </ul>
                  ) : null}
                </div>
              </li>
            );
          })}
          {/* While Ziki works on it, it types, on its side, as in any chat. */}
          {pending ? (
            <li className="flex items-end gap-2" data-testid="chat-typing">
              <span aria-hidden="true" className="mb-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zk-text text-zk-surface shadow-none">
                <ZikiMark className="h-3 w-auto" />
              </span>
              <div className="relative rounded-2xl rounded-bl-[4px] bg-zk-chip px-3 py-2.5">
                <span aria-hidden="true" className="absolute bottom-0 -left-1.5 h-3 w-3 bg-zk-chip [clip-path:polygon(100%_0,0_100%,100%_100%)]" />
                <span className="sr-only">Ziki is typing</span>
                <span aria-hidden="true" className="flex items-center gap-1">
                  {[0, 1, 2].map((dot) => (
                    <span key={dot} className="h-1.5 w-1.5 rounded-full bg-zk-muted" style={{ animation: `zk-typing 1.2s ${dot * 0.15}s ease-in-out infinite` }} />
                  ))}
                </span>
              </div>
            </li>
          ) : null}
        </ol>
      </div>
    </div>
  ) : null;

  return (
    <div ref={panelRef} role="group" data-idea-chat-open="" aria-label={ariaLabel} className={`min-w-0 flex-1 basis-72 ${className}`}>
      {title ? (
        <div className="mb-3 flex min-h-7 items-center justify-between gap-2">
          <h3 className="m-0 text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">{title}</h3>
          {shown ? closeButton : null}
        </div>
      ) : null}
      {header}
      {conversation}
      <div
        role="presentation"
        // A click anywhere in the box that isn't a control (the empty space under the text, beside +) puts the
        // cursor in the text, ready to type.
        onMouseDown={(event) => {
          const target = event.target as HTMLElement;
          if (target.closest("button, a, input, textarea, [role='menu']")) return;
          event.preventDefault();
          box.current?.focus();
        }}
        className="relative z-[1] cursor-text rounded-panel border border-black/[0.06] bg-zk-surface px-4 pb-2.5 pt-3 shadow-none focus-within:border-electric-blue-strong/50"
      >
        <label htmlFor={boxId} className="sr-only">{inputLabel}</label>
        <textarea
          id={boxId}
          ref={box}
          rows={1}
          value={text}
          disabled={pending}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(event) => onTextChange(event.target.value)}
          onPaste={files?.paste}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSend();
            }
          }}
          className="block max-h-[220px] min-h-[28px] w-full resize-none border-0 bg-transparent p-1 text-[14px] leading-6 text-zk-text placeholder:text-zk-muted focus:outline-none"
        />
        {files?.chips}
        {shownError ? <p role="alert" className="m-0 mt-1 px-1 text-xs text-zk-bad-fg">{shownError}</p> : null}
        <div className="mt-2 flex items-center justify-between gap-2">
          {/* + opens the menu: Attach files, Record screen, Capture area. */}
          {files?.controls ?? <span />}
          <button
            type="button"
            onClick={onSend}
            disabled={pending || uploading || !text.trim()}
            aria-label={sendLabel}
            title="Send"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-zk-text text-zk-surface transition disabled:opacity-30"
          >
            {pending ? (
              <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            )}
          </button>
        </div>
      </div>
      {files?.dialog}
    </div>
  );
}
