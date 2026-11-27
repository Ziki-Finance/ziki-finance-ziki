"use client";

import { PRIMARY_ACTION } from "@/lib/ui-style";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { askSite, replaceScan, siteChat, talkToSecurityAssistant } from "@/app/actions/security-assistant";
import { TARGET_KIND_LABEL } from "@/lib/security-checks";
import { Avatar } from "@/components/avatar";
import { ClaudeWorking } from "@/components/claude-working";
import { useChatAttachments } from "@/components/chat-attachments";
import { Typed } from "@/components/typed-text";
import { ZikiMark } from "@/components/ziki-mark";
import { parseSecurityTarget, PRIVATE_TARGET_ERROR } from "@/lib/security-checks/target";
import type { AssistantTurn } from "@/lib/security-checks/assistant";
import type { PreviewSummary } from "@/lib/security-checks/preview-summary";
import { PreviewResult } from "./preview-result";
import { SCAN_BAR_MS, ScanProgress } from "./scan-progress";

const MESSAGE_MAX = 600;
/** How long the Ideas-style thinking lines show before the Scanning bar. */
const THINK_MS = 1500;

/** What Ziki is doing while it answers, typed out like the Ideas chat. */
const WORKING_STEPS = [
  "Reading what you wrote…",
  "Working out what you want to secure…",
  "Checking it's a website, server or repo…",
  "Writing back…",
];

/**
 * The conversation, kept while the client moves around Security and back, so
 * nothing typed or said is lost. It lives only in this browser tab's memory:
 * a refresh starts afresh.
 */
const kept: { turns: ChatItem[]; text: string; started?: string; open?: boolean; focus?: ChatFocus; thread: SavedMessage[]; finished?: boolean } = { turns: [], text: "", thread: [] };

/**
 * The site this chat is about once one is scanned (16 Nov, Tolu): from then on
 * the conversation is that site's saved chat, the same one its scan page shows,
 * so it's the same wherever it's opened. `after` is the last saved message at
 * the scan's answer (the chat that led to it, already shown above): only what
 * comes after it is added below. Null for a site scanned before: all of it shows.
 */
type ChatFocus = { checkId: string; site: string; after: string | null };

/** The saved messages after `after` (all of them when it's null or no longer among the latest). */
function since(messages: SavedMessage[], after: string | null): SavedMessage[] {
  if (!after) return messages;
  const at = messages.findIndex((message) => message.id === after);
  return at === -1 ? messages : messages.slice(at + 1);
}
type SavedMessage = { id: string; role: "user" | "assistant"; text: string };

/**
 * Whether the chat was left open: "See progress" opens the scan's page, and
 * coming back finds the chat as it was, until the person closes it.
 */
export function chatLeftOpen(): boolean {
  return Boolean(kept.open);
}

/**
 * Open or close the kept chat. A site's conversation carries on from its
 * scan's page ("Ask about <site>"), so the Assets page has no way back into a
 * closed one (15 Nov, Tolu).
 */
export function keepChatOpen(open: boolean) {
  kept.open = open;
}

/** "+ Add asset" starts a fresh conversation; the last one is gone (each site's chat is still saved on its page). */
export function startNewChat() {
  kept.turns = [];
  kept.text = "";
  kept.focus = undefined;
  kept.thread = [];
  kept.finished = false;
}

/**
 * A scan was removed (18 Nov, Chloe): its result must not wait in the chat. The kept conversation is cleared and
 * the box closed, so going back to Security shows a fresh, closed chat.
 */
export function forgetChatAfterRemove() {
  startNewChat();
  kept.started = undefined;
  kept.open = false;
  // A chat box already open on this page closes too (ScansArea listens).
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("zk:chat-forget"));
}

/** A message in the chat; a reply can carry a quick scan of the site. */
type ChatItem = AssistantTurn & { scan?: { target: string; summary: PreviewSummary | null; note: string | null; checkId: string | null; already?: boolean } };

/**
 * The box on Security, with Ziki's AI behind it (#security-checks, 14 Nov plan
 * C1 and C3). It looks like the Ideas box. Paste a link and its quick scan runs
 * here, then it's added to the person's scans; type anything else ("I want to
 * secure my shop's website") and the reply asks for what's missing. There is no
 * proof step, and the chat stays on the page after each answer.
 */
export function SecurityChat({
  id = "security-chat",
  focusOnOpen = false,
  startWith,
  onSeeProgress,
  onScanned,
  onClose,
  placeholder = "Tell Ziki what you want to secure",
  newChat = false,
  onNewChat,
  me,
}: {
  id?: string;
  focusOnOpen?: boolean;
  /** An address brought from the public page after sign-up: sent once, so its quick scan starts on arrival. */
  startWith?: string;
  /**
   * Once a scan is in, a blue button sits beside Send (it stays while typing), which opens the scan's page:
   * "See progress" while the agents are checking, "See results" once their report is posted.
   * The chat stays open for when they come back. Without it, the chat just carries on.
   */
  onSeeProgress?: (checkId: string) => void;
  /** A scan just came in and is in the person's scans; its card can wait until "See progress". */
  onScanned?: (checkId: string) => void;
  /** The X at the box's top right: closes the chat. */
  onClose?: () => void;
  /** What the empty box says before anything is said. */
  placeholder?: string;
  /** On top of the page, as Marketing's (23 Nov, Chloe): the conversation scrolls in its own space, and "New chat" under the box starts over. */
  newChat?: boolean;
  /** "New chat" was pressed: the scan it was about can show in the list again. */
  onNewChat?: () => void;
  /** Who is typing, for their picture beside their messages (as Your App's chat). */
  me?: { name: string | null; image: string | null };
}) {
  const router = useRouter();
  const [turns, setTurns] = useState<ChatItem[]>(() => kept.turns);
  const [text, setText] = useState(() => kept.text);
  /** The scanned site the chat is now about, and its saved messages since the scan (read from the database). */
  const [focus, setFocus] = useState<ChatFocus | undefined>(() => kept.focus);
  const [thread, setThread] = useState<SavedMessage[]>(() => kept.thread);
  /** The focused scan's agents' report is posted: the button beside Send says "See results", not "See progress". */
  const [finished, setFinished] = useState(() => kept.finished ?? false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // + on the box, as Your App's (#idea-chat): attach files, record the screen or capture an area. Shown on the Security page.
  const files = useChatAttachments({ disabled: pending });
  /** A site was sent: think first, like the Ideas chat, then show the scan's progress. */
  const [thinking, setThinking] = useState(false);
  /** Sending something the person has already seen scanned (from the public page): no waiting lines. */
  const [quiet, setQuiet] = useState(false);
  const thinkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (thinkTimer.current) clearTimeout(thinkTimer.current);
  }, []);
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLOListElement>(null);
  const value = text.trim();
  const parsed = value ? parseSecurityTarget(value) : null;
  const target = parsed?.ok ? parsed.target : null;
  const isPrivate = parsed !== null && !parsed.ok && parsed.error === PRIVATE_TARGET_ERROR;
  const errorId = `${id}-error`;

  useEffect(() => {
    if (focusOnOpen) box.current?.focus();
  }, [focusOnOpen]);
  // Keep the conversation for when the client comes back to it.
  useEffect(() => {
    kept.turns = turns;
    kept.text = text;
    kept.focus = focus;
    kept.thread = thread;
    kept.finished = finished;
  }, [turns, text, focus, thread, finished]);
  // The site's saved chat is the record: read it when the chat opens, when the
  // focus changes, and whenever the page comes back into view, so anything said
  // on the scan's page shows here too.
  useEffect(() => {
    if (!focus) return;
    let live = true;
    const load = () => {
      siteChat(focus.checkId)
        .then((answer) => {
          if (!live || !answer.ok) return;
          setThread(since(answer.messages, focus.after));
          // A scan can finish while the chat is open: read again with the messages, so the button keeps up.
          setFinished(answer.finished);
        })
        .catch(() => {});
    };
    load();
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [focus]);
  // Keep the newest message in view.
  useEffect(() => {
    log.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [turns, thread, pending]);
  // Grow with the text, up to a few lines.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  function send() {
    sendText(value);
  }

  function startOver() {
    startNewChat();
    setTurns([]);
    setText("");
    setFocus(undefined);
    setThread([]);
    setFinished(false);
    setError(null);
    files.clear();
    onNewChat?.();
    box.current?.focus();
  }

  /** The agent reads text only: it hears that files came with the message (as Marketing's chat does), then the box empties. */
  function withFiles(words: string): string {
    const count = newChat ? files.ids.length : 0;
    if (count) files.clear();
    return count ? `${words}\n\n(The person attached ${count} file${count === 1 ? "" : "s"}, such as screenshots.)` : words;
  }

  function sendText(raw: string, instant = false) {
    const words = raw.trim();
    if (!words || pending || files.uploading) return;
    // About the scanned site (anything that isn't a new address): it goes to that
    // site's saved chat, and Claude answers from all of it, wherever it was said.
    if (focus && !parseSecurityTarget(words).ok) {
      askAboutFocus(focus, withFiles(words.slice(0, MESSAGE_MAX)));
      return;
    }
    const next: ChatItem[] = [...turns, { role: "user", text: withFiles(words.slice(0, MESSAGE_MAX)) }];
    setTurns(next);
    setText("");
    setError(null);
    // Brought from the public page, the person has just watched this scan: show its result straight away,
    // with no thinking lines or Scanning bar (the server still has that result, so it comes back at once).
    setQuiet(instant);
    if (!instant) {
      setThinking(true);
      if (thinkTimer.current) clearTimeout(thinkTimer.current);
      thinkTimer.current = setTimeout(() => setThinking(false), THINK_MS);
    }
    const started = Date.now();
    startTransition(async () => {
      try {
        // Only the words go to the server, never a scan card.
        const answer = await talkToSecurityAssistant(next.map(({ role, text }) => ({ role, text })));
        // A fresh scan waits for the thinking lines and the Scanning bar to finish, like the public page.
        if (!instant && answer.kind === "scan" && !answer.already && answer.summary) {
          const left = THINK_MS + SCAN_BAR_MS - (Date.now() - started);
          if (left > 0) await new Promise((done) => setTimeout(done, left));
        }
        if (answer.kind === "error") {
          setError(answer.error);
          return;
        }
        if (answer.kind === "scan") {
          setTurns([...next, { role: "assistant", text: answer.reply, scan: { target: answer.target, summary: answer.summary, note: answer.note, checkId: answer.checkId, already: answer.already } }]);
          // From here the chat is about this site. A new scan's saved chat starts with what was just said (shown above), so
          // only what comes after is added below it; a site already scanned brings its whole saved conversation.
          if (answer.checkId) {
            const checkId = answer.checkId;
            const saved = answer.already ? null : await siteChat(checkId).catch(() => null);
            setThread([]);
            setFinished(answer.finished ?? false);
            setFocus({ checkId, site: answer.target, after: saved?.ok ? (saved.messages.at(-1)?.id ?? null) : null });
          }
          // Added to the person's scans: the list below picks it up.
          if (answer.checkId) onScanned?.(answer.checkId);
          if (answer.checkId && !answer.already) router.refresh();
          return;
        }
        if (answer.kind === "go") {
          kept.turns = [];
          kept.text = "";
          router.push(answer.href);
          return;
        }
        setTurns([...next, { role: "assistant", text: answer.reply }]);
      } catch {
        setError("Ziki couldn't answer just now. Try again.");
      }
    });
  }

  function askAboutFocus(about: ChatFocus, question: string) {
    // Show the question at once; the saved chat replaces it when the answer is in.
    setThread((current) => [...current, { id: `pending-${Date.now()}`, role: "user", text: question }]);
    setText("");
    setError(null);
    startTransition(async () => {
      try {
        const answer = await askSite(about.checkId, question);
        if (answer.ok) {
          setThread(since(answer.messages, about.after));
          setFinished(answer.finished);
        } else setError(answer.error);
      } catch {
        setError("Ziki couldn't answer just now. Try again.");
      }
    });
  }

  // Brought an address from the public page: send it once, as if typed. Kept in
  // memory, so it isn't sent again when the page swaps the empty box for the list.
  useEffect(() => {
    if (!startWith || kept.started === startWith) return;
    kept.started = startWith;
    sendText(startWith, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startWith]);
  const lastUser = [...turns].reverse().find((turn) => turn.role === "user")?.text ?? "";
  const lastTarget = lastUser ? parseSecurityTarget(lastUser) : null;
  // The scan the latest answer is about, once it's in the person's scans: "See progress" shows it in the list.
  const finishedCheckId = focus?.checkId ?? null;
  // Only while the answer is still coming: not while the list below refreshes after it.
  const waiting = pending && turns.at(-1)?.role === "user" && !quiet;
  // A question about the scanned site is being answered.
  const threadWaiting = pending && thread.at(-1)?.role === "user";
  const scanning = waiting && !thinking && lastTarget?.ok === true;

  // On the Security page the chat is Your App's (#project-chat, 23 Nov, Chloe): Ziki on the left and you on the right,
  // each with a picture, in bubbles with a tail, on a sheet of paper rising out of the box that closes with ×.
  // Elsewhere (the entry dialog) it keeps its own bubbles.
  const lastAssistant = newChat ? (thread.length ? (thread.at(-1)?.role === "assistant" ? `t${thread.length - 1}` : null) : turns.at(-1)?.role === "assistant" ? `c${turns.length - 1}` : null) : null;
  const bubble = (mine: boolean, words: string, key: string) =>
    newChat ? (
      <div className={`flex items-end gap-2 ${mine ? "flex-row-reverse" : ""}`}>
        {mine ? (
          <Avatar name={me?.name ?? "You"} image={me?.image ?? null} size="sm" className="mb-0.5 !h-6 !w-6 shadow-none" />
        ) : (
          <span aria-hidden="true" className="mb-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zk-text text-zk-surface shadow-none">
            <ZikiMark className="h-3 w-auto" />
          </span>
        )}
        <div
          className={`relative max-w-[75%] px-3 py-1.5 text-[13px] leading-relaxed shadow-none ${mine
            ? "rounded-2xl rounded-br-[4px] bg-zk-text text-zk-surface"
            : "rounded-2xl rounded-bl-[4px] bg-zk-chip text-zk-text"}`}
        >
          <span
            aria-hidden="true"
            className={`absolute bottom-0 h-3 w-3 ${mine ? "-right-1.5 bg-zk-text [clip-path:polygon(0_0,0_100%,100%_100%)]" : "-left-1.5 bg-zk-chip [clip-path:polygon(100%_0,0_100%,100%_100%)]"}`}
          />
          <span className="sr-only">{mine ? "You: " : "Ziki: "}</span>
          {!mine && key === lastAssistant ? <Typed text={words} /> : <span className="whitespace-pre-wrap break-words">{words}</span>}
        </div>
      </div>
    ) : mine ? (
      <p className={`${PRIMARY_ACTION} m-0`}>
        <span className="sr-only">You: </span>
        {words}
      </p>
    ) : (
      <p className="m-0 w-fit whitespace-pre-wrap break-words rounded-panel rounded-tl-md border border-zk-border bg-zk-surface px-4 py-2 text-[15px] text-zk-text2">
        <span className="sr-only">Reply: </span>
        {words}
      </p>
    );
  const place = (mine: boolean, wide = false) => (newChat ? (wide ? "w-full" : "") : mine ? "ml-auto max-w-[85%]" : `mr-auto ${wide ? "w-full" : "max-w-[90%]"}`);

  const conversation = turns.length || thread.length ? (
    <ol ref={log} aria-label="Conversation with Ziki" aria-live="polite" className={`m-0 flex list-none flex-col gap-2.5 p-0 ${newChat ? "pr-6" : ""}`}>
      {turns.map((turn, index) => (
        <li key={index} className={turn.role === "user" ? place(true) : `${place(false, Boolean(turn.scan))} flex flex-col gap-2`}>
          {turn.role === "user" ? bubble(true, turn.text, `c${index}`) : (
            <>
              {turn.text ? bubble(false, turn.text, `c${index}`) : null}
              {turn.scan ? <ScanCard scan={turn.scan} /> : null}
            </>
          )}
        </li>
      ))}
      {/* The site's saved chat since the scan: the same messages its scan page shows. */}
      {thread.map((message, index) => (
        <li key={message.id} className={place(message.role === "user")}>
          {bubble(message.role === "user", message.text, `t${index}`)}
        </li>
      ))}
      {threadWaiting ? (
        <li className="mr-auto w-full max-w-[90%]">
          <ClaudeWorking steps={["Reading the chat about this site…", "Writing back…"]} statusText="Ziki is reading your message." />
        </li>
      ) : null}
      {waiting ? (
        // The same "Claude is working" lines as the Ideas chat, for this job.
        <li className="mr-auto w-full max-w-[90%]">
          {scanning && lastTarget?.ok ? (
            <ScanProgress site={lastTarget.target.value} kind={lastTarget.target.kind} />
          ) : (
            <ClaudeWorking steps={WORKING_STEPS} statusText="Ziki is reading your message." />
          )}
        </li>
      ) : null}
    </ol>
  ) : null;

  return (
    <div className={newChat ? "flex flex-col" : "flex flex-col gap-3"}>
      {newChat && conversation ? (
        // Your App's sheet of paper above the box: it scrolls once it is tall; × closes it and starts over.
        <div className="relative mx-auto mb-4 w-[calc(100%-1rem)] max-w-[820px] rounded-panel bg-white pb-3 shadow-none">
          <button
            type="button"
            onClick={startOver}
            disabled={pending}
            aria-label="Close the chat"
            title="Close"
            className="absolute right-2 top-2 z-10 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-zk-muted transition hover:bg-zk-chip hover:text-zk-text disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-electric-blue"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
          <div className="max-h-[300px] overflow-y-auto px-5 pb-4 pt-4">{conversation}</div>
        </div>
      ) : conversation}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        noValidate
      >
        <div className={`relative rounded-panel bg-zk-surface px-4 pb-2.5 pt-3 focus-within:border-electric-blue-strong/50 ${newChat ? "z-[1] border border-black/[0.06] shadow-none" : "border border-zk-border shadow-none"}`}>
          {/* Close, like the X on Ziki's dialogs (add-confirmation-dialog.tsx). */}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              title="Close chat"
              className="absolute right-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zk-muted hover:bg-zk-chip hover:text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          ) : null}
          <label htmlFor={id} className="sr-only">What do you want to secure?</label>
          <textarea
            id={id}
            ref={box}
            name="target"
            rows={1}
            value={text}
            disabled={pending}
            maxLength={MESSAGE_MAX}
            placeholder={focus ? `Ask about ${focus.site}` : turns.length ? "Reply to Ziki" : placeholder}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : `${id}-reading`}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
            className="block min-h-[28px] w-full resize-none border-0 bg-transparent p-1 pr-9 text-[15px] leading-6 text-zk-text placeholder:text-zk-muted focus:outline-none"
          />
          {newChat ? files.chips : null}
          {newChat && files.error ? <p role="alert" className="m-0 mt-1 px-1 text-xs text-zk-bad-fg">{files.error}</p> : null}
          <div className="mt-2 flex items-center justify-between gap-3">
            {newChat ? files.controls : null}
            <p id={`${id}-reading`} aria-live="polite" className="m-0 min-w-0 flex-1 truncate px-1 text-[13px] text-zk-muted">
              {target ? (
                <span className="inline-flex items-center gap-1.5 text-zk-ok-fg">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                  {TARGET_KIND_LABEL[target.kind]}: <span className="font-semibold">{target.value}</span>
                </span>
              ) : isPrivate ? (
                <span className="text-zk-bad-fg">That&apos;s a private address</span>
              ) : null}
            </p>
            {/* See progress (or See results once the report is posted) and Send side by side (16 Nov): typing never hides the way to the scan's page. */}
            <div className="flex shrink-0 items-center gap-2">
              {onSeeProgress && finishedCheckId ? (
                <button
                  type="button"
                  // The conversation stays: coming back from the scan's page finds it open, with anything said there.
                  onClick={() => onSeeProgress(finishedCheckId)}
                  className={`${PRIMARY_ACTION} shrink-0`}
                >
                  {finished ? "See results" : "See progress"}
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </button>
              ) : null}
              <button
                type="submit"
                disabled={pending || files.uploading || !value}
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
          </div>
        </div>
        {error ? <p id={errorId} role="alert" className="m-0 mt-2 px-2 text-sm text-zk-bad-fg">{error}</p> : null}
        {/* Under the box, as Marketing's "Marketing yourproduct.com" (24 Nov, Chloe): the site the chat is about, while
            it's scanned and after. Nothing when the chat isn't about a site. */}
        {newChat && (focus || (scanning && lastTarget?.ok)) ? (
          <p className="m-0 mt-2 px-2 text-[12px] text-zk-muted">
            {focus ? (
              <>
                {finished ? "Securing" : "Scanning"}{" "}
                <Link href={`/security/checks/${focus.checkId}`} className="rounded-sm font-semibold text-zk-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue">
                  {focus.site}
                </Link>
                {finished ? null : "…"}
              </>
            ) : (
              <>Scanning <span className="font-semibold text-zk-text2">{lastTarget?.ok ? lastTarget.target.value : ""}</span>…</>
            )}
          </p>
        ) : null}
        {newChat ? files.dialog : null}
      </form>
    </div>
  );
}

/** The quick scan in the chat: its locked rows, and that it's now in the person's scans with agents checking it. */
function ScanCard({ scan }: { scan: NonNullable<ChatItem["scan"]> }) {
  // Already in their scans: show the saved result and ask, like "this file already exists, replace it?".
  if (scan.already && scan.checkId) return <AlreadyScanned scan={scan} checkId={scan.checkId} />;
  const added = scan.checkId && !scan.already ? (
    <p className="m-0 text-[13px] leading-snug text-zk-muted">
      Saved to your scans. Agents are checking it now.
    </p>
  ) : null;
  if (scan.summary) return <PreviewResult summary={scan.summary}>{added}</PreviewResult>;
  return (
    <div className="flex w-full flex-col gap-3 rounded-2xl border border-zk-border bg-zk-surface p-4 text-left">
      <p className="m-0 text-sm leading-relaxed text-zk-text2">{scan.note ?? "The quick scan couldn't run just now."}</p>
      {added}
    </div>
  );
}

/**
 * A site already in the person's scans (#security-checks): its saved result,
 * and "Replace it with a new scan?" with Replace and Keep. Replace runs the
 * Scanning bar, saves the new result over the old one on the same card, and
 * shows it here; Keep leaves the saved result as it is.
 */
function AlreadyScanned({ scan, checkId }: { scan: NonNullable<ChatItem["scan"]>; checkId: string }) {
  const router = useRouter();
  const [state, setState] = useState<"ask" | "scanning" | "replaced" | "kept">("ask");
  const [summary, setSummary] = useState<PreviewSummary | null>(scan.summary);
  const [error, setError] = useState<string | null>(null);

  async function replace() {
    setState("scanning");
    setError(null);
    try {
      const [answer] = await Promise.all([replaceScan(checkId), new Promise((done) => setTimeout(done, SCAN_BAR_MS))]);
      if (!answer.ok) {
        setError(answer.error);
        setState("ask");
        return;
      }
      setSummary(answer.summary);
      setState("replaced");
      router.refresh();
    } catch {
      setError("The scan couldn't run just now. Try again in a moment.");
      setState("ask");
    }
  }

  if (state === "scanning") return <ScanProgress site={scan.target} />;

  const footer = (
    <div className="flex flex-col gap-2 border-t border-zk-divider pt-3">
      {state === "replaced" ? (
        <p className="m-0 text-[13px] leading-snug text-zk-muted">Replaced with a new scan. Its card in your scans shows this result now.</p>
      ) : state === "kept" ? (
        <p className="m-0 text-[13px] leading-snug text-zk-muted">Kept the saved result. It&apos;s on its card in your scans.</p>
      ) : (
        <>
          <p className="m-0 text-[13px] leading-snug text-zk-text2">{error ?? scan.note}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={replace} className={PRIMARY_ACTION}>
              Replace
            </button>
            <button type="button" onClick={() => setState("kept")} className="inline-flex h-8 items-center rounded-control border border-zk-border bg-zk-surface px-4 text-[13px] font-semibold text-zk-text hover:border-zk-accent hover:text-zk-accent">
              Keep
            </button>
          </div>
        </>
      )}
    </div>
  );
  if (summary) return <PreviewResult summary={summary}>{footer}</PreviewResult>;
  return <div className="flex w-full flex-col gap-3 rounded-2xl border border-zk-border bg-zk-surface p-4 text-left">{footer}</div>;
}
