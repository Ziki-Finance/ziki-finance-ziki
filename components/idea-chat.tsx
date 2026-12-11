"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { createBugAction } from "@/app/actions/issues";
import { askProjectChatAction } from "@/app/actions/project-chat";
import { IDEA_ADDED_EVENT } from "@/lib/just-added";
import type { ProjectRef } from "@/lib/project-paths";
import { useChatAttachments } from "@/components/chat-attachments";
import { ChatBox } from "@/components/chat-box";
import { TOOL_BUTTON } from "@/lib/ui-style";

/** The first line, as the idea's title: up to 120 characters, without Markdown marks. */
function titleFrom(text: string): string {
  const line = text.split("\n").map((l) => l.replace(/^[#>*\-\s]+/, "").trim()).find(Boolean) ?? "";
  const title = line.length > 120 ? `${line.slice(0, 117).trimEnd()}…` : line;
  return title.length >= 3 ? title : "New ticket";
}

/**
 * Add Idea as a chat box (#idea-chat): the button opens a composer on its
 * right, in the list's header bar above the table, which grows to hold it,
 * like a chat with an assistant. Type the idea, and with + attach files,
 * record the screen or capture an area of it (kept as images): the same +
 * menu as Marketing's chat (components/chat-attachments.tsx). Send with
 * Enter (Shift+Enter for a new line). It files an idea in this project with
 * the first line as its title; agents structure it afterwards, as any
 * unstructured draft.
 */
export function IdeaChat({
  projectId,
  className = "",
  alwaysOpen = false,
  placeholder,
  chatSlug,
  me,
  onSent,
}: {
  projectId: string;
  className?: string;
  /** Just the box, open from the start and never closed (the Ideas empty state). */
  alwaysOpen?: boolean;
  placeholder?: string;
  /**
   * The project chat (#project-chat): given the project, the box is a conversation with Ziki instead of a form. Ziki
   * replies, sets the product's basics as they're given (lib/project-chat/assistant.ts) and files described work as an
   * idea, with the attached files.
   */
  chatSlug?: ProjectRef;
  /** Who is chatting: their picture goes beside their messages. */
  me?: { name: string | null; image: string | null };
  /** Stay on this page once it's filed, and run this instead of opening the new idea (First questions). */
  onSent?: () => void;
}) {
  const [open, setOpen] = useState(alwaysOpen);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const files = useChatAttachments({ disabled: pending });
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  // The conversation with Ziki (#project-chat), oldest first; the page keeps it, the server doesn't.
  const [turns, setTurns] = useState<{ role: "user" | "assistant"; text: string; activity?: string[]; images?: string[] }[]>([]);

  // Escape closes; a click outside closes it while nothing is typed or attached.
  useEffect(() => {
    if (!open || alwaysOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target) && !text.trim() && files.count === 0) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, alwaysOpen, text, files.count]);

  /**
   * File work as an idea: the first line is its title. From the project chat it stays on the page (#just-added): the
   * feed below refreshes and flashes the new idea. Elsewhere the action takes you to it.
   */
  async function fileIdea(body: string) {
    const data = new FormData();
    data.set("title", titleFrom(body));
    data.set("description", body);
    data.set("proofLinks", "");
    data.set("projectId", projectId);
    data.set("isReport", "true");
    if (files.ids.length) data.set("attachmentIds", files.ids.join(","));
    if (chatSlug) data.set("stay", "true");
    const result = await createBugAction(data);
    if (result?.error) {
      setError(result.error);
      return;
    }
    // #llm-budget: filed as typed because the organisation's LLM allowance is used up.
    if (result?.notice) setError(result.notice);
    if (chatSlug && result?.ticketNumber) {
      files.clear();
      router.refresh();
      window.dispatchEvent(new CustomEvent(IDEA_ADDED_EVENT, { detail: { number: result.ticketNumber } }));
    }
  }

  /** The project chat: send the conversation, show Ziki's reply, refresh what it set, file what it filed. */
  function talk(body: string) {
    const history = [...turns.map(({ role, text: said }) => ({ role, text: said })), { role: "user" as const, text: body }];
    setTurns((previous) => [...previous, { role: "user", text: body, images: files.previews }]);
    setText("");
    setError(null);
    startTransition(async () => {
      try {
        const answer = await askProjectChatAction(chatSlug!, history);
        if (!answer.ok) {
          setError(answer.error);
          return;
        }
        setTurns((previous) => [...previous, { role: "assistant", text: answer.reply, activity: answer.activity }]);
        if (answer.changed.length) router.refresh();
        if (answer.idea) await fileIdea(answer.idea);
      } catch (thrown) {
        unstable_rethrow(thrown);
        setError("Could not reach Ziki. Try again.");
      }
    });
  }

  function send() {
    const body = text.trim();
    if (chatSlug) {
      if (!body || pending || files.uploading) return;
      talk(body);
      return;
    }
    if (body.length < 10) {
      setError("Say a little more: at least 10 characters.");
      return;
    }
    if (files.uploading) return;
    setError(null);
    const data = new FormData();
    data.set("title", titleFrom(body));
    data.set("description", body);
    data.set("proofLinks", "");
    data.set("projectId", projectId);
    data.set("isReport", "true");
    if (files.ids.length) data.set("attachmentIds", files.ids.join(","));
    if (onSent) data.set("stay", "true");
    startTransition(async () => {
      try {
        // On success the action takes you to the new idea, unless this box stays where it is.
        const result = await createBugAction(data);
        if (result?.error) setError(result.error);
        else if (onSent && result?.ok) {
          setText("");
          // #llm-budget: filed as typed because the organisation's LLM allowance is used up.
          if (result.notice) setError(result.notice);
          onSent();
        }
      } catch (thrown) {
        unstable_rethrow(thrown);
        setError("Could not send the ticket. Try again.");
      }
    });
  }

  const button = (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => boxRef.current?.focus());
        }}
        aria-expanded={open}
        title="Add ticket"
        className={`issues-new ${TOOL_BUTTON} justify-center ${className}`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Add ticket
      </button>
    </>
  );
  // The box, and the conversation so far above it (#project-chat): Ziki's one chat widget (components/chat-box.tsx).
  const composer = (
    <ChatBox
      turns={chatSlug ? turns.map((turn, index) => ({
        key: index,
        text: turn.text,
        mine: turn.role === "user",
        who: turn.role === "user" ? { name: me?.name ?? "You", image: me?.image ?? null } : null,
        activity: turn.activity,
        images: turn.images,
      })) : []}
      typeNewest
      onClose={() => setTurns([])}
      text={text}
      onTextChange={setText}
      onSend={send}
      pending={pending}
      error={error}
      files={files}
      boxRef={boxRef}
      panelRef={panelRef}
      // In the header bar, to the right of the Add Idea button, above the table: it takes the rest of the bar (its own
      // row when there's no room) and the bar grows to hold it.
      className={className}
      ariaLabel="Add a ticket"
      inputLabel="Your idea"
      sendLabel={chatSlug ? "Send" : "Send ticket"}
      placeholder={placeholder ?? "Describe it: what's wrong or missing, and what should happen…"}
    />
  );
  if (!open) return button;
  if (alwaysOpen) return composer;

  return (
    <>
      {button}
      {composer}
    </>
  );
}
