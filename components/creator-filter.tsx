"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CREATOR_PARAM } from "@/lib/idea-filters";

type Person = { id: string; name: string };

/**
 * The Creator filter on the ideas and issues lists (#1613): search for a person and pick them to see only what they
 * filed (an agent's filings count as its reporter's). It sets `?creator=` alongside the other filters; Clear shows
 * every creator again. The panel is placed on the page, since the table clips what overflows it.
 */
export function CreatorFilter({ people }: { people: Person[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);

  const currentId = searchParams.get(CREATOR_PARAM);
  const current = currentId ? people.find((person) => person.id === currentId) ?? null : null;
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (needle ? people.filter((person) => person.name.toLocaleLowerCase().includes(needle)) : people).slice(0, 30);
  }, [people, query]);

  function place() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) setPosition({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
  }

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  function pick(id: string | null) {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("page");
    if (id) next.set(CREATOR_PARAM, id);
    else next.delete(CREATOR_PARAM);
    const qs = next.toString();
    setOpen(false);
    setQuery("");
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <>
      <span className="inline-flex items-center">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => {
            if (!open) place();
            setOpen(!open);
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
          data-testid="creator-filter"
          className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-electric-blue ${
            current ? "border-blue-300 bg-blue-50 text-blue-700" : "border-zk-border bg-zk-surface text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
          } ${current ? "rounded-r-none border-r-0" : ""}`}
        >
          {current ? `Creator: ${current.name}` : "Creator"}
        </button>
        {current ? (
          <button
            type="button"
            onClick={() => pick(null)}
            aria-label={`Clear the Creator filter (${current.name})`}
            title="Show every creator"
            className="inline-flex h-8 items-center rounded-lg rounded-l-none border border-blue-300 bg-blue-50 px-2 text-[13px] text-blue-700 hover:bg-blue-100"
          >
            ×
          </button>
        ) : null}
      </span>

      {open && position ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Filter by creator"
          style={{ position: "fixed", top: position.top, right: position.right }}
          className="z-50 flex w-64 flex-col gap-2 rounded-2xl border border-zk-border bg-zk-surface p-3 text-left font-sans normal-case shadow-none"
        >
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search people"
            aria-label="Search people"
            className="h-8 w-full rounded-lg border border-zk-border bg-zk-surface px-2 text-[13px] text-zk-text focus:border-electric-blue-strong focus:outline-none"
          />
          <ul className="m-0 max-h-64 list-none overflow-y-auto p-0" role="listbox" aria-label="People">
            <li>
              <button type="button" role="option" aria-selected={!current} onClick={() => pick(null)} className="w-full rounded-lg px-2 py-1.5 text-left text-[13px] text-zk-text2 hover:bg-zk-chip">
                Everyone
              </button>
            </li>
            {matches.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={person.id === currentId}
                  onClick={() => pick(person.id)}
                  className={`w-full rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-zk-chip ${person.id === currentId ? "font-semibold text-zk-text" : "text-zk-text"}`}
                >
                  {person.name}
                </button>
              </li>
            ))}
            {matches.length === 0 ? <li className="px-2 py-1.5 text-[13px] text-zk-muted">Nobody matches.</li> : null}
          </ul>
        </div>
      ) : null}
    </>
  );
}
