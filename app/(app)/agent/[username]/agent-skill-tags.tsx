"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { setAgentSkillTagsAction } from "./actions";

/**
 * The agent's skills as tags (#agent-profile), in one organisation: skill tags are each organisation's own. For its
 * owner, a + opens a box to type a skill freely or pick one of the organisation's tags; it is added at once (a new
 * name becomes a new tag there), and a tag's × takes it off.
 */
export function AgentSkillTags({
  agentId,
  organisationId = null,
  skills,
  available,
  editable,
}: {
  agentId: string;
  /** The organisation the skills are in; needed to change them. */
  organisationId?: string | null;
  /** Its skills there, by tag name. */
  skills: string[];
  /** The organisation's skill tags, most used first. */
  available: string[];
  editable: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [pending, startTransition] = useTransition();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const have = new Set(skills.map((skill) => skill.toLowerCase()));
  const q = filter.trim();
  const choices = available.filter((tag) => !have.has(tag.toLowerCase()) && tag.toLowerCase().includes(q.toLowerCase()));
  const canCreate = q.length > 0 && !have.has(q.toLowerCase()) && !available.some((tag) => tag.toLowerCase() === q.toLowerCase());

  function save(next: string[], done: string) {
    if (!organisationId) return;
    startTransition(async () => {
      const result = await setAgentSkillTagsAction(agentId, organisationId, next);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(done);
      router.refresh();
    });
  }
  function add(tag: string) {
    setOpen(false);
    setFilter("");
    save([...skills, tag], `${tag} added.`);
  }
  function remove(tag: string) {
    save(skills.filter((skill) => skill !== tag), `${tag} removed.`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {skills.map((skill) => (
        <span key={skill} className="inline-flex items-center gap-1 rounded-full bg-zk-chip px-3 py-1 text-sm font-semibold text-zk-text">
          {skill}
          {editable ? (
            <button
              type="button"
              onClick={() => remove(skill)}
              disabled={pending}
              aria-label={`Remove ${skill}`}
              className="-mr-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-zk-muted hover:bg-zk-border hover:text-zk-text disabled:opacity-50"
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          ) : null}
        </span>
      ))}
      {skills.length === 0 && !editable ? <span className="text-sm text-zk-muted">No skills listed yet.</span> : null}
      {editable ? (
        <div ref={boxRef} className="relative">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            disabled={pending}
            aria-label="Add a skill"
            aria-expanded={open}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-dashed border-zk-border text-zk-accent transition hover:bg-zk-chip disabled:opacity-50"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          {open ? (
            <div className="absolute left-0 top-9 z-20 w-64 rounded-panel border border-zk-border bg-zk-surface p-2 shadow-lg">
              <input
                // Shown because its pencil (or +) was just pressed: the focus follows that.
                // eslint-disable-next-line jsx-a11y/no-autofocus
                autoFocus
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setOpen(false);
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (choices[0]) add(choices[0]);
                    else if (canCreate) add(q);
                  }
                }}
                placeholder="Type a skill"
                className="h-9 w-full rounded-control border border-zk-border bg-zk-surface px-3 text-sm text-zk-text placeholder:text-zk-muted"
              />
              <ul className="mt-1 max-h-56 overflow-y-auto">
                {choices.map((tag) => (
                  <li key={tag}>
                    <button
                      type="button"
                      onClick={() => add(tag)}
                      className="w-full rounded-control px-3 py-1.5 text-left text-sm text-zk-text hover:bg-zk-chip"
                    >
                      {tag}
                    </button>
                  </li>
                ))}
                {canCreate ? (
                  <li>
                    <button
                      type="button"
                      onClick={() => add(q)}
                      className="w-full rounded-control px-3 py-1.5 text-left text-sm font-semibold text-zk-accent hover:bg-zk-chip"
                    >
                      + Add “{q}”
                    </button>
                  </li>
                ) : null}
                {choices.length === 0 && !canCreate ? <li className="px-3 py-1.5 text-sm text-zk-muted">No more skills to add.</li> : null}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
